# BV-28 debt cleanup: smoke drivers, flaky spec, dead `saveCalibration`

Linear BV-28. Branch `chore/bv-28-debt-cleanup` (from `origin/main` + cherry-pick `170e40d`). Debt table: `docs/planning/session-plan-2026-12-22.md`, items 1, 3, 6. Item 7 (`ui/menu` inputs) is in BV-28 but not in this run.

No visible change. Mode: automatic (user 2026-12-22): plan → critic → final plan → chunks, no stops. Critic: 17 objections, all folded in below (C1…C17); C1 was wrong (scan pages exist, untracked).

## Chunk 1 — smoke drivers → «Відкрити» dialog (`electron/main.ts` only)

Since BV-6, «Скан…» and «Запис…» are in `<app-open-dialog>`, opened by the rail's `<app-open-button variant="icon">` (button `aria-label="Відкрити"` inside `app-composition-rail`).

**Scan driver** (~296–335):
1. On `/composition`, click the rail's «Відкрити»; wait for `app-open-dialog dialog[open]`.
2. Wait until «Скан…» exists and is enabled (`canStart`), click (C4).
3. Poll for «Вибрати сторінки…» (step `scan-type`), wait until enabled, click. Don't touch the `.seg` type buttons: default is composition (C6).
4. Done = busy (`app-piece-header .status`) seen and ended, the 1500 ms sleep kept, and `dialog[open]` gone. Failure = `.error`, or busy ended with the dialog still open / no title (cancel, picked-none) (C5).
5. Keep the «Панель «Скан»» toggle + `app-scan-viewer` count; it is a data check. Verify it in the real run (C7).

**Audio driver** `smokeAudio` (~375–435): do not touch the wizard half (C9). After it: `/composition` → rail «Відкрити» → dialog → wait until «Запис…» is enabled (calibration re-read, `canRecord`), error `record button disabled` on timeout → click. Rest unchanged.

- `smokeAudio` runs in the renderer via `toString()`: helpers must be defined inside it, not at module level (C3).
- Update every comment that says the buttons are in the rail: `grep -n "Відкрити\|rail" electron/main.ts` (header 28–40, `smokeAudio` JSDoc, inline comments) (C8).

**Real smoke run** (C2), production mode, never the real profile:
```
npx ng build && npm run electron:compile
# scan run, fresh temp dir
BANDURA_SMOKE=1 BANDURA_SMOKE_USERDATA=<new temp dir> BANDURA_SMOKE_SCAN="<abs>/.claude/new-feature-planning/bandura-visual-prd/inputs/scans/pro-supruna/супрун 1.png" npx electron .
# audio run, another fresh temp dir
BANDURA_SMOKE=1 BANDURA_SMOKE_USERDATA=<new temp dir> BANDURA_SMOKE_AUDIO="<abs>/…/inputs/recordings/strings-1-21.wav;<abs>/…/inputs/recordings/chords.wav" npx electron .
```
Both must print `SMOKE {"ok":true…}`; report `checks.scan` / `checks.audio`. Temp dirs go in the session scratchpad.

## Chunk 2 — flaky spec + remove `InstrumentSession.saveCalibration` (`src/app/**`)

**#3 flaky spec** («setActive switches the bandura…», `instrument-session.spec.ts:54`). Mechanism (C14): `activeInstruments()` (`core/library/instruments/rules.ts:26`) sorts by `createdAt`, then id; `'druha' < 'my-bandura'`, so on a millisecond tie between the seed and `saveInstrument(druha)` druha becomes the oldest = the active fallback → wrong `def`, `transport.loads` 1 not 2.
1. Reproduce first: a scratch spec (deleted afterwards) that pins `Date.now` around the seed and the save, confirming exactly this test's assertions fail. Record the evidence in the progress log. If it does not reproduce, investigate the 5 s Vitest timeout / `reads` race instead and report; no blind timeout raise.
2. Fix: `saveOtherBandura` (or `nextMillisecond`) at every direct second-bandura save where the spec expects «Моя бандура» to stay oldest (C15): `instrument-session.spec.ts:56`, `:86`, `chord-sheet.spec.ts:38`, `piece-header.spec.ts:54`. `recording-recognizer.spec.ts:83` calls `setActive('druha')` and is safe; check `instrument-session.spec.ts:207-208` and leave it if «Моя бандура» is seeded first.

**#6 remove `saveCalibration`** (no production callers; core `library.saveCalibration` stays):
1. Remove the method and `keepInMemory` if unused elsewhere. Header: drop the `saveCalibration` lines (47–48) and change "a calibration and a rename are kept in memory" to the rename only. Drop imports that become unused (C12).
2. New helper in `src/app/testing/banduras.ts` (C10, C11): `saveCalibrationFor(library, instruments, cal, name)` = `library.saveCalibration(cal, name)` then `instruments.setActive(<current active id>)` as the re-read (keeps the active bandura; it writes the settings row, which is fine for these specs).
3. Update all 9 call sites: `instrument-session.spec.ts:91`, `:294`; `open-dialog.spec.ts:113`; `open-flow.spec.ts:239`; `instruments.spec.ts:219`; `recording-recognizer.spec.ts:34` (setup after `instruments.ready`, the heavy one; C13), `:90` (needs druha active after the re-read, as now), `:148`, `:161`, `:177`.
4. `instrument-session.spec.ts:84` "a calibration is kept for its own bandura…": keep via the helper (the store-for-own-bandura rule is library behaviour). Remove only the calibration assertions from the no-library test (~290–298); keep its rename and `setActive('druha') → false` lines (C12).

**Checks** (C16, C17): the deterministic repro fails before the fix and passes after; `npx ng test --watch=false` 3× green (includes `core-boundary.spec.ts`); `npm run build` ok.

## Chunks

| # | Chunk | Agent | Files | Check |
|---|---|---|---|---|
| 1 | Smoke drivers | `electron-specialist` (frontmatter model) | `electron/main.ts` | electron tsc; the two real smoke runs ok |
| 2 | Flaky spec + `saveCalibration` | `angular-specialist` (frontmatter model) | `src/app/**` (instrument, testing, 6 spec files) | repro before/after; full specs 3×; build |

Run one after the other (chunk 1's build must not see half-edited `src/app`). No commits by agents; the chunks touch different files, so each can be committed separately.

## Decisions

| # | Question | Answer |
|---|---|---|
| E1 | Smoke profile | Fresh temp dir per run (`BANDURA_SMOKE_USERDATA`), never the real one |
| E2 | `ui/menu` inputs (#7) in this run | No: user picked #1, #3, #6 |
| E3 | Commits | None by agents; user commits per chunk |
| E4 | Agent model | Frontmatter (Sonnet); no `model` override |
| E5 | Flaky-spec fix without a deterministic repro | No: repro first, else report the timeout evidence |

## Steps

- [x] Critic review (17 objections)
- [x] Final plan
- [x] Chunk 1
- [x] Chunk 2
- [x] Final check: full specs, `npm run build` (bundle size), electron tsc

## Progress log

| Date | Note |
|---|---|
| 2026-12-22 | BV-28 created; branch cut; plan drafted; critic 17 objections folded in (C1 wrong: scan pages exist untracked) |
| 2026-12-22 | Chunk 1 done (`electron/main.ts`: scan driver + `smokeAudio` go through the rail «Відкрити» dialog; header comments updated). electron tsc ok, `ng build` + `electron:compile` ok. |
| 2026-12-22 | Smoke scan (prod, fresh userData): ok, name «супрун», panel 1 page / 255 boxes, 19.1 s |
| 2026-12-22 | Smoke audio (prod, fresh userData): ok, 21 rows / 21 measured, calibration 1438 ms, transcribe 1644 ms, «chords» 119 notes, 6 s total. First attempt failed only on a bad `/c/...` path from Git Bash (use `C:/...`) |
| 2026-12-22 | Chunk 2 repro: scratch spec with `Date.now` pinned (seed + `saveInstrument(druha)` tie) → «setActive switches…» fails `transport.loads` 1, expected 2 (druha already the active fallback; the `def().name` assertion passes, as druha is active from the start). With `saveOtherBandura` under a 100 ms-bucket clock it passes 3×. Scratch spec deleted. |
| 2026-12-22 | Chunk 2 fix: `saveOtherBandura` at `instrument-session.spec.ts` (setActive, calibration-kept tests), `chord-sheet.spec.ts:38`, `piece-header.spec.ts:54`; `:207-208` and `recording-recognizer.spec.ts:83` left (seeded first / `setActive('druha')`). |
| 2026-12-22 | Chunk 2 #6: `InstrumentSession.saveCalibration` + `keepInMemory` removed, header fixed; `saveCalibrationFor` in `testing/banduras.ts`; 9 call sites updated; no-library test trimmed. |
| 2026-12-22 | Chunk 2 checks: `ng test --watch=false` 3×: 80 files / 737 tests green each; `npm run build` ok, initial total 640.34 kB raw / 175.16 kB transfer. |
| 2026-12-22 | Final check (orchestrator): electron tsc ok; `ng test` 4th run 80 files / 737 tests green; no `InstrumentSession.saveCalibration` left in `src/app`. BV-28 #7 (`ui/menu` inputs) still open. |
