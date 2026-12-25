# CLAUDE.md — Bandura Visual

## Project Overview

Personal Windows desktop app: a sheet-music player for the bandura. It shows which string to pluck when, on a drawing of the instrument and a piano-roll. A score comes from MusicXML or MIDI, from a scanned page (OMR via Audiveris), or from a recording of the user's own playing. Electron 45 + Angular 21 renderer + framework-free TypeScript core. One user, local-first.

- PRD and architecture: `.claude/new-feature-planning/bandura-visual-prd/` (`prd.md`, `architecture.md`, `final-plan.md` = finished MVP)
- Current plan and backlog: `.claude/new-feature-planning/v2-redesign-and-replan/` (`plan.md` = decisions D22+, `stories.md` = stories `BV-NN`, which are also in Linear)
- Language: code, comments and docs in English (some older comments are Ukrainian); UI labels in Ukrainian; in docs quote them in «» with a translation

## Commands

```bash
npm run electron:dev       # ng serve (port 4300) + Electron with --dev; F12 = DevTools
npm run electron:start     # production build, then Electron
npm run electron:dist      # ng build → tsc -p tsconfig.electron.json → electron-builder --win nsis (release/)
npm run build              # renderer only (dist/bandura-visual)
npx ng test --watch=false  # all specs, Vitest via @angular/build:unit-test (src/**/*.spec.ts)
npx tsc -p tsconfig.electron.json --noEmit   # type-check the main process
```

`npm start` / `ng serve` runs the renderer in a browser: no `window.banduraDesktop`, so scan, recordings and file dialogs are off.

## Structure

| Path | What |
|---|---|
| `src/core/` | Framework-free domain logic. `core-boundary.spec.ts` fails on any `@angular`, `rxjs`, `zone.js` or `app/` import |
| `src/app/` | Angular UI, one folder per feature (`bandura`, `bandura-wizard`, `piano-roll`, `scan-viewer`, `library`, `editing`, `transcription`, `recording`, …) |
| `src/styles/colors.scss` | Every colour of the app (`--bv-*` tokens). Components and the piano-roll canvas use only these |
| `electron/` | Main process + preload. Built by `tsconfig.electron.json` → `dist-electron/` |
| `engines/audiveris/` | OMR engine. `runtime/` (≈ 165 MB, with JRE) is not in git; see its README |
| `spikes/` | Python experiments (OMR comparison, recording transcription). Reference only, not shipped |

## Core: how a piece flows

```
MusicXML / MIDI ─ core/score ─┐
scan pages ─ (main: Audiveris) ─ core/recognition ─┤
WAV / take ─ core/recognition/recording ──────────┘
        → Score (linear quarters) ─ core/timeline buildTimeline(score, instrument) → Timeline (seconds, strings)
        → core/playback Transport (AudioWorklet, Karplus-Strong per string + sopilka voice)
core/bandura-wizard — table of the setup wizard (21 takes → notes, `referenceHz`, state per string) → def + calibration;
core/library — stores Scores, banduras, calibrations (Dexie); core/instrument — stored bandura def + 21-string layout + calibration → Instrument (reference vs sounding Hz), mapPitch / mapFrequency; core/recording — microphone → WAV (`startRecording`) or live chunks for the tuner (`startListening`, nothing kept);
core/tuner — live microphone chunks → pitch of the string being tuned (MPM + FFT refine) → string + cents against `tunerTargets(def)`
```

Each module's `index.ts` is its entry point: its header comment explains how the module works and where each part lives. Read it before changing the module. Sub-folders are named after what they answer (`model/`, `store/`, `rules/`, `signal/`, …).

## Library (Dexie)

- `core/library` = IndexedDB through Dexie, in the renderer (`openDb` in `store/database.ts`, DB `bandura-visual-library`). Tables (schema 6; v6 sets every bandura's `referenceHz` to ET + transposition + its offset): `scans` (pages owner, type composition / exercise), `compositions` (`scanId`), `versions`, `pages`, `calibrations` (per instrument), `instruments` (banduras; «Моя бандура» seeded once by the v5 upgrade / on populate), `settings` (`activeInstrumentId`). Groups «Скани» / «Файли» / «Записи» are derived (`shelf()`, `trash()`).
- Every operation is one Dexie transaction. A schema change is a new `dexie.version(n)` with an upgrade, never an edit of an old version.
- Score ⇄ stored JSON goes through `core/score` `scoreToJson` / `scoreFromJson` (schemaVersion 1). Duplicates are detected by `contentHash`.
- Rows carry `rev` and `deletedAt` for the planned Supabase sync (stories BV-50…52).
- Tests use `fake-indexeddb` (pass it as `indexedDB` in `openDb` options).

## OMR (Audiveris)

- Only main runs Audiveris (`electron/recognition/`): file dialog → one child process per page → MusicXML + `sheet#1.xml` from the `.omr` project (note-head boxes).
- The renderer never sees paths. It gets MusicXML text per page and builds the Score itself with `core/recognition` `scoreFromScan`: the two lowest staves = bandura, the staff above = voice.
- Engine lookup: `BANDURA_AUDIVERIS_HOME` → `<resources>/engines/audiveris` → `engines/audiveris/runtime/`.

## Electron and IPC

- Renderer is sandboxed (`contextIsolation`, no Node, `sandbox`). Production serves the build from the custom scheme `app://bandura/`, not `file://`, because `fetch`, AudioWorklet and IndexedDB need it.
- One bridge object: `electron/preload.ts` exposes `window.banduraDesktop`. Its type is `src/app/desktop/desktop-api.ts`, which both tsconfigs include. Renderer code checks that it is defined.
- Channels: `recordings:save`, `recordings:show-folder`, `recordings:show-file`, `audio:open`, `recognize:scan`, `recognize:cancel`, event `recognize:progress`. A new channel = type in `desktop-api.ts` + preload + `ipcMain.handle` in `main.ts` (validate arguments there).
- CSP is set in `main.ts` (`buildCsp`). `blob:` is allowed for the AudioWorklets.
- Smoke mode: `BANDURA_SMOKE=1` (+ `_SCAN`, `_AUDIO`, `_IDB`, `_USERDATA`) drives the real app and prints `SMOKE {json}`. See the header of `electron/main.ts`.

## Conventions

- Deep modules: small public surface in `index.ts`, behaviour behind it. Keep `src/core` free of the framework.
- Angular: standalone components, signals, built-in control flow, `inject()`, zoneless (no zone.js). Component files `name.ts/.html/.scss/.spec.ts`.
- Specs sit next to the code. Core logic is unit-tested without Web Audio or Electron.
- Hands are removed (D22): no `hand` in the Score, the highlighting or the colour tokens; MusicXML hand words are ignored on import.
- Design mockups are the source of truth for appearance. Don't invent colours; add tokens to `colors.scss` only when approved.
- UI checks are done by the user, not by agents.

## Sessions and Git

- Sessions: `/StartSession` (optional `focus=feature|bug|refactor|maintenance|debt`) → work → `/EndSession message="…"`. Files in `docs/planning/`: `session-state.json`, `CURRENT-STATE.md`, `session-summary-YYYY-MM-DD.md`; commit them as `Session YYYY-MM-DD: summary, current state, handoff`.
- Plans: `.claude/new-feature-planning/<feature>/` (plan, critic objections). Every task: plan → critic subagent → final plan → code, in chunks. `docs/specs/` and `knowledge/` hold only workflow templates: the real docs are the plan folders.
- Branches: `feat/bv-<n>-<slug>`, `fix/bv-<n>-<slug>`, `chore/bv-<n>-<slug>`, `refactor/<slug>`; session files on `infr/session-state-DD-MM`.
- Commits: `BV-<n>: <what>`, or `BV-<n> chunk <k>: <what>` (one commit per chunk). No AI attribution lines.
- PRs target `main`. Before picking a base, check that the previous PR is merged.
- New branch or worktree: start from the branch the user names; if none is named, from an up-to-date `main`. Say the base before creating it.

## Agent Routing

This project uses the **angular-electron** variant. When performing coding tasks:
- Prefer the variant's specialists for work in their domain:
  - `angular-specialist`: renderer UI in `src/app/`
  - `electron-specialist`: main process, packaging, Audiveris process handling in `electron/`
  - `ipc-architect`: new or changed channels across `desktop-api.ts`, preload and `main.ts`
- Fall back to the base `code-writer` for generic code no specialist covers, including `src/core/` domain logic, build scripts and config
- Base agents retained for: review, testing, documentation, planning, analysis
- Spawn agents without a `model` override: the frontmatter sets the model (`angular-specialist` sonnet, `reviewer` opus). Override only when the plan says why.
