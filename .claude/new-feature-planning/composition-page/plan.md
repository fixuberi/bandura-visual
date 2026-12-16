# The «Композиція» page redesign — plan (BV-13, Linear BV-7)

Status: **done** · 2026-12-16 · 2026-12-16 · branch `feat/bv-7-composition-page` (from `main` 4cf127e)
Story: [stories.md → BV-13](../v2-redesign-and-replan/stories.md) · Wireframe: [composition-b.html](../page-wireframes/wireframes/composition-b.html) (D38, W3, W4, W11, W15, W16)

## What exists

- Shell (`app.ts/.html/.scss`): 72 px rail with the three nav icons + `<router-outlet>`. No way for a page to add to the rail.
- `pages/composition/`: header bar («Бандура» + `PlayerControls`), stage (bandura + side: chords, missing notes, legend), piano-roll, «Скан» panel on the right.
- `player-controls/`: one component with everything — open file / demo / scan (+ progress, «Скасувати») / recording; piece name; play, seek, time (per frame, O14); tempo, loop, metronome, voice + volume, latency, «Назви струн»; `<app-recorder>`; `session.error`.
- `piano-roll/`: its own bar on top — «Скан» toggle, «Редагувати», grid / shift / align (while editing), «Скасувати» / «Повторити» (always).
- `ui/menu`: «⋯» dropdown on `popover`; closes on any button click → not usable for flyouts with live controls.
- No Space shortcut. Bundle 595.1 kB of the 600 kB warning budget.

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| K1 | Status: scan / recording recognition progress, «Скасувати», `session.error` (were in the toolbar; not in the wireframe) | Status line under the piece title in the side column: progress text + «Скасувати»; errors in `--bv-error` | approved |
| K2 | «Запис» flyout content; sign on the rail while recording with the flyout closed | Everything the recorder has now (mic, ● / ■, meter, time, name, saved line with «Показати теку», «Розпізнати», «Калібрувати за цим записом»). While recording the mic icon is pressed (ink) with the elapsed time under it; no new colours | approved |
| K3 | «Скасувати» / «Повторити» outside editing (now always visible; manual string choice is undoable) | Only in the edit bar; Ctrl+Z / Ctrl+Y keep working everywhere | approved |
| K4 | «З бібліотеки…» in «Відкрити» before BV-6 | Navigates to «Бібліотека»; BV-6 replaces it | approved |
| K5 | Space = play / pause (wireframe tooltip «Грати (пробіл)») | Yes, on «Композиція», also while editing; ignored while typing in a field or with a dialog open | approved |
| K6 | Bundle budget (595.1 / 600 kB) | Lazy-load «Інструменти» (`loadComponent`) and the library dialogs (versions, scan pages: `@defer`). Reverses «no lazy routes» (G4, routing plan) for these. Still over 600 kB → ask | approved |
| K7 | How a page adds tools to the shell rail | `RailSlot` root service holds a `TemplateRef`; the shell renders it under the nav (`ngTemplateOutlet`); «Композиція» registers its `<ng-template>` and clears it on destroy. Tools stay in the page's own template | default |
| K8 | Flyouts | New `ui/flyout`: icon button + `popover="auto"` panel to the right of the rail (anchor positioning, as `ui/menu`); stays open on inner clicks; closes on outside click / Esc. `aria-pressed` on the trigger when its feature is on (loop) | default |
| K9 | Icons | One `ui/icons.ts` with the wireframe's paths (open, play, pause, loop, view, edit, mic) + the nav paths now in `app.ts` | default |
| K10 | Rail seek | Vertical range, start at the top (`writing-mode: vertical-lr`), fills the rest of the rail height; time «0:42.3 / 2:15.0» above it in two lines; both written per frame (O14) | default |
| K11 | Piece header in the side column | Title + meta: source («скан · N сторінок», «MusicXML», «MIDI», «запис», «демо»). «грає на …» not shown until BV-30 (as B6). Nothing open → «Нічого не відкрито» | default |
| K12 | «Вигляд» flyout | «Назви струн» + «Панель «Скан»»; the «Скан» checkbox leaves the piano-roll bar. `showLabels` moves from the page to a root `CompositionView` service (rail template and stage share it) | default |
| K13 | Edit bar | Rail ✎ toggles editing (pressed while on). Bar = the roll's current edit controls, above «Звук», only while editing, + «Готово» (exits editing). Hint line under the roll as now | default |
| K14 | Piano-roll height | Unchanged (320 px + voice lane); the bandura takes the rest of the height | default |
| K15 | Colours | `--bv-*` tokens and `color-mix` of ink / paper only; no new tokens | default |

## Design

```
┌rail┬──────────── stage ─────────────┬scan┐
│nav │ bandura (100% h) │ side: title, │    │
│ ── │                  │ status (K1), │    │
│open│                  │ Акорди,      │    │
│ ▶  │                  │ missing,     │    │
│time│                  │ legend       │    │
│seek├──────────────────────────────────┤    │
│loop│ edit bar (only while editing)    │    │
│view│ Звук: tempo · metronome · voice ·│    │
│ ✎  │   volume · latency               │    │
│mic │ piano-roll (full width) + hint   │    │
└────┴──────────────────────────────────┴────┘
```

Files (`pages/composition/` = the page; parts in folders named after what they are):
- `composition.ts/.html/.scss` — page grid + the rail `<ng-template>` (registered in `RailSlot`).
- `rail/` — rail tools: open, playback (play, time, seek — per frame), loop, view, edit, record (hosts `<app-recorder>`).
- `sound-bar/` — the «Звук» row (from `PlayerControls`).
- `edit-bar/` — the roll's edit controls (from `piano-roll.html`); the roll keeps only the canvas + hint.
- `piece-header/` — title, meta, status (K1).
- `player-controls/` is removed. `OpenActions` (library) is reused for «Відкрити» (navigating to the current page is a no-op).
- Shell: `RailSlot` (`app/ui/rail-slot.ts`), `ui/flyout/`, `ui/icons.ts`; `app.ts` header comment updated.

## Steps

- [x] Answers K1–K6 ✅
- [x] Chunk 1 — shell rail slot (K7), `ui/flyout` (K8), `ui/icons.ts` (K9), lazy loading (K6) (angular-specialist, Sonnet); specs; build size noted ✅
- [ ] Chunk 2 — page: rail tools, piece header, sound bar, edit bar out of the roll, `PlayerControls` removed, K1–K5, K10–K14 (angular-specialist, Opus); specs ✅
- [x] Chunk 3 — docs (`app.ts` header; CLAUDE.md needs no change), smoke selectors in `electron/main.ts`; review: 397 tests ✅, build 595.66 kB ✅, electron tsc ✅, basic smoke ok ✅ (scan / audio smoke not run: no sample files given) ✅
- [x] You: UI check ✅
- [x] Story BV-13 ✅, Linear BV-7 Done

## Log

| Date | Event |
|---|---|
| 2026-12-16 | Plan drafted; K1–K6 open, K7–K15 defaults |
| 2026-12-16 | K1–K6 answered (K6: lazy-load instead of a bigger budget) |
| 2026-12-16 | Chunk 1: `RailSlot` (`ui/rail-slot.ts`), `app-flyout` (`ui/flyout/`), `app-icon` + `ICONS` (`ui/icons.ts`), global `.bv-rail-tool` (`src/styles/rail.scss`); «Інструменти» lazy, library dialogs in `@defer`; 379 tests, bundle 587.9 kB (no warning) |
| 2026-12-16 | Chunk 2: page grid, `rail/` (one `CompositionRail` in the rail template), `piece-header/` (K1, K11 — page count from the Score), `sound-bar/`, `edit-bar/`, `CompositionView`, Space (K5), `ui/keys.ts`; `player-controls/` removed; 397 tests, bundle 595.66 kB |
| 2026-12-16 | Chunk 3: smoke mode pointed at the new page (`app-composition-rail`, `app-piece-header`, busy = status line); smoke ok |
| 2026-12-16 | UI check passed; BV-7 done |
