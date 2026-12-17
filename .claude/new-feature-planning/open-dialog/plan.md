# The «Відкрити» dialog — plan (BV-12, Linear BV-6)

Status: **done** · 2026-12-17 · branch `feat/bv-6-open-dialog` (from `main`; PR #9 BV-15 is open, no shared code)
Story: [stories.md → BV-12](../v2-redesign-and-replan/stories.md) · D27 (exercises via scan upload), D38, B1 ([library-page/plan.md](../library-page/plan.md)), K4 ([composition-page/plan.md](../composition-page/plan.md)) · No wireframe of the dialog itself; the entry points are in [library.html](../page-wireframes/wireframes/library.html) and [composition-b.html](../page-wireframes/wireframes/composition-b.html)

## What exists

- `library/open-actions.ts` `OpenActions` (B1): `file(File)`, `demo()`, `scan()`, `recording()`; each goes to «Композиція» once the piece is on its way (scan / recording: as soon as a file is picked).
- Entry points: «Бібліотека» `«Відкрити ▾»` menu (Скан…, Файл…, Запис…, Демо); «Композиція» rail flyout «Відкрити» (same + «З бібліотеки…» → navigates to «Бібліотека», K4). Each page has its own hidden `<input type=file>`.
- `scan/scan-import.ts` `ScanImport.open(onPicked?)`: main shows the OS file dialog and runs Audiveris; `busy` (true already while the OS picker is open), `progressText`, `cancel()` (a no-op in main before the job starts); loads into the player, then `lib.keep(…, scanType: 'composition')`.
- `transcription/recording-recognizer.ts` `openAndTranscribe(onPicked?)`: `busy` is set only after pick + decode; no cancel; the DSP worker (`dsp/dsp-client.ts`) is one Web Worker per job, already `terminate()`d after it.
- Progress + «Скасувати» (scan) and recording progress show in the «Композиція» piece header (`piece-header`).
- `LibrarySession`: `shelf()`, `refresh()`, `open(id)` (flushes edits; false when gone), `keep()` (returns void), `currentId`. Core `create` ignores `scanType` for pages of a known scan and for duplicate content.
- `ui/confirm` + `ConfirmDialog` in the app shell = the pattern for an app-wide modal (`close` event → state; jsdom has no `showModal`, falls back to the `open` attribute).

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| O1 | Shape | One modal dialog, opened by «Відкрити» on both pages: Скан… / Файл… (MusicXML, MIDI) / Запис… (WAV) / З бібліотеки… / Демо. The scan step (type, progress) is in it too. Replaces the «Відкрити ▾» menu and the rail flyout | approved (user) |
| O2 | When «Композиція чи вправа» (D27) | Before picking pages: switch «Композиція / Вправа» (default «Композиція»), then «Вибрати сторінки…» | approved (user) |
| O3 | «З бібліотеки» | A list in the dialog with a search field, recently changed first; «Відкрити» loads the stored doc (no recognition). Not shown on the «Бібліотека» page | approved (user) |
| O4 | During recognition | The dialog shows progress + «Скасувати» + «Сховати». On success with the dialog shown: close, load, «Композиція» | approved (user) |
| O5 | Where the dialog lives | One `<app-open-dialog>` in the app shell (like `ConfirmDialog`), no `@defer` (critic #10; measure the build delta, defer only if > 15 kB); a root service `OpenFlow` (`app/open/`) owns the steps and replaces `OpenActions` | default |
| O6 | Steps | `choose` → `scan-type` → `picking` («Вибір сторінок…» / «Вибір файлу…», no buttons: the OS picker is modal) → `working` (progress, «Скасувати», «Сховати») → closed. `library` from `choose`. OS picker cancelled → back to the step it came from (`scan-type` / `choose`). «Назад» from `scan-type` / `library` | default |
| O7 | A hidden job ends | **Saved to the library only**; the player is not touched. The «Відкрити» button (library header; rail icon + piece header status line on «Композиція») shows the state: while running «Розпізнаю 2/3…» (click → dialog on `working`), after «Готово: <title> — Відкрити» (click → `lib.open(id)` + «Композиція»); a failure → «Не вдалося: …» there | approved (user) |
| O8 | Cancel | Scan: `ScanImport` keeps `cancelRequested`; a result arriving after a cancel is dropped (critic #6) → `choose`, no error line. Recording: new `RecordingRecognizer.cancel()` — the worker is terminated, the job ends as cancelled → `choose` | approved (user) |
| O9 | Browser (no Electron) | Скан hidden (needs main). Запис hidden too, as now, although `browserPick` would work — kept out to match the desktop-only recording flow | default |
| O10 | Library list content | All active compositions flattened from the shelf (`updatedAt` of the composition), kind tag («композиція» / «вправа» for scan compositions by the scan's type, «файл», «запис»), scan title as a subtitle when the scan has several compositions; the playing one marked «зараз відкрито» and disabled; case-insensitive title search; `lib.refresh()` on opening the list; `open` false → error line + refresh | default |
| O11 | «Відкрити» while a job runs | Opens the dialog on `working`. Start buttons are disabled while anything runs: scan, recording, or a calibration (`recognizer.busy() === 'calibrate'` → hint «Йде калібрування») | default |
| O12 | Known pages, another type | Type kept; the dialog / status shows «Ці сторінки вже в бібліотеці як композиція — тип не змінено» (`keep` returns `CreateResult`; compare with the scan's stored type) | approved (user) |
| O13 | «Запис…» without a calibration | Disabled, with a hint and a «Калібрувати» link to «Інструменти» | approved (user) |
| O14 | Errors | `OpenFlow` shows `PlayerSession.error` inside the dialog (cleared on `show()`); a failed start stays on `choose`; navigation only when the error is null (as `OpenActions` did) | default |
| O15 | Esc / close | `choose` / `scan-type` / `library`: Esc closes. `working`: Esc = «Сховати» (`cancel` handled with `preventDefault`, never cancels the job). `picking`: nothing to do (OS modal). `visible` follows the `close` event | default |

## Critic objections

12 objections from a critic subagent (0 blockers, 8 major). Accepted: #3 (`starting` guard, calibration busy), #4 (errors in the dialog, O13, O14), #5 (Esc, O15), #6 (late cancel), #8 (`picking` phase in `ScanImport` instead of `onPicked`), #10 (no `@defer`), #11 (list details, O10), #12 (tests and wiring). Decided by the user: #1 + #7 (O7), #2 (O12), #9 (O8).

## Design

```
app/open/
  open-flow.ts        root service: step, scanType, query, notice, job state (running / done / failed) for the chip;
                      show / hide / start / cancel; wraps ScanImport, RecordingRecognizer, LibrarySession, Router
  open-dialog/        <app-open-dialog> in the app shell: native <dialog>, steps as @switch, the library list
  open-button/        «Відкрити» button + job chip, used on «Бібліотека» (primary) and in the rail (icon)
  library-list.ts     pure: shelf → rows (kind, subtitle, date), filter, sort (+ spec)
```

- `ScanImport`: `phase` signal (`idle | picking | running`), `open({ scanType })` returns the recognized `{ score, title, pages, report }` or a cancelled / failed result — it no longer loads or saves; `OpenFlow` decides (O4: load + keep + align + navigate; O7: keep only). Alignment (D19) stays in `ScanImport` as a step `OpenFlow` calls after loading.
- `RecordingRecognizer`: `cancel()`; `openAndTranscribe` split the same way (pick → `phase`, transcribe → result), `busy` set before the pick.
- `LibrarySession.keep` returns `CreateResult | null`.
- `OpenActions` removed; `library.ts` / `rail.ts` use `<app-open-button>`; their hidden file inputs move into the dialog. `piece-header` keeps its progress line and shows the chip state.

## Steps

- [x] Plan + critic (12 objections) + user answers ✅
- [x] Chunk 1 — services: `ScanImport` phases / result / late cancel / `scanType`; `RecordingRecognizer` cancel + phases; `LibrarySession.keep` result; `OpenFlow` + `library-list.ts`. Specs: double start, picker cancelled, late cancel, hidden job keeps only, shown job loads + navigates, error keeps `choose`, known-pages notice, calibration busy, recording cancel (angular-specialist, Opus) ✅
- [x] Chunk 2 — UI: `<app-open-dialog>` in the shell, `<app-open-button>` on both pages + piece header chip, `OpenActions` + menu + flyout + file inputs removed, headers. Specs: steps render, Esc in `working` hides, list search / current disabled, chip states (angular-specialist, Opus) ✅
- [x] Chunk 3 — docs (headers, `app.ts` map, CLAUDE.md if needed), review: tests, build (size delta), electron tsc ✅: 489 tests (3 runs green; the occasional `instrument-session.spec` flake is the same-millisecond `createdAt` one, fixed on PR #9 by `nextMillisecond`), build 626.68 kB (+23.4 vs main, dialog +15.04 — at the O5 limit, not deferred), electron tsc ✅; CLAUDE.md needs no change
- [x] You: UI check ✅. Looked at: dialog steps, chip on «Відкрити» (library) / dot on the rail icon + piece header line, Esc in every step = hide, «Запис…» without calibration, known-pages notice
- [x] Story BV-12 ✅, Linear BV-6 Done ✅

## Log

| Date | Event |
|---|---|
| 2026-12-17 | O1–O4 answered by the user (recommended options); plan drafted |
| 2026-12-17 | Critic: 12 objections; O7, O8, O12, O13 answered by the user (recommended options); design revised |
| 2026-12-17 | Chunk 1: `ScanImport` / `RecordingRecognizer` phases + results (no load / save), late cancel, recording cancel (worker abort), `keep` → `CreateResult` (background keep leaves the player alone), `OpenFlow`, `library-list.ts`; `OpenActions` = temporary adapter; disk-full interruption recovered; 480 tests, 611.64 kB (+8.36) |
| 2026-12-17 | Chunk 2: `<app-open-dialog>` in the shell, `<app-open-button>` (primary / icon + dot) + shared `job-chip/` (library header, piece header), recording «Скасувати» in the piece header; `OpenActions`, the «Відкрити ▾» menu, the rail flyout and both file inputs removed; 489 tests, 626.68 kB (+15.04, not deferred) |
| 2026-12-17 | Chunk 3: review green; waiting for UI check. Left as is: `ui/menu` `trigger` / `primary` / `align` inputs now used only by its spec |
| 2026-12-17 | UI check passed; done, PR to main |
