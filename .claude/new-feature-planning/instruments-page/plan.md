# The «Інструменти» page — plan (BV-34, Linear BV-15)

Status: **waiting for UI check** · 2026-12-17 · branch `feat/bv-15-instruments-page` (from `main`)
Story: [stories.md → BV-34](../v2-redesign-and-replan/stories.md) · Wireframe: [instruments.html](../page-wireframes/wireframes/instruments.html) (D38, W9, W10, W15) · Model: [banduras/plan.md](../banduras/plan.md)

Questions were answered with the recommended option automatically (user, 2026-12-17: "pick recommended option automatically"). Deliberate deviation from the wireframe: no bandura drawing next to the strings table (I8).

## What exists

- Page `pages/instruments`: heading + `<app-calibration-panel>` (button «Калібрування» + modal dialog) + recognizer progress + error line.
- `InstrumentSession` (app/instrument): the one owner of the active bandura, its playing calibration and its history. `read()` = `activeInstrument()` + `calibrations(id)` (two transactions).
- `RecordingRecognizer.calibrate(take)` measures against the **active** bandura's def; `saveCalibration` stores for `cal.instrumentId`. The recorder row's «Калібрувати за цим записом» sets `panelOpen` and navigates to `/instruments`.
- core/library: `instruments()`, `saveInstrument(def)` (`{...old, ...clean}`), `activeInstrument()` (falls back to the oldest live row), `setActiveInstrument(id)`, `saveCalibration` (clears a pin), `latestCalibration`, `calibrations(id)`. `InstrumentRow.activeCalibrationId` exists; no API sets it. No delete, no rename.
- UI kit: `ui/menu`, `ui/confirm` (`Confirm.ask`), `library/shelf/rename-field`, `library/wording` `formatDate`. `text/pitch-name` gives «фа♯ першої октави» from a spelling — not the «фа♯4» the wireframe shows; no midi → name helper exists.
- Out of scope: tuner (BV-35 / Linear BV-16), setup wizard (BV-33 / Linear BV-14), suggested note (BV-32 / Linear BV-13).

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| I1 | Tab click vs active bandura | A tab only shows a bandura («viewed»); «Зробити активною» (menu + meta line button) makes it play. The page keeps `requestedId`; `viewed = banduras.find(requestedId) ?? active` (critic #3) | auto (recommended) |
| I2 | «+ Додати бандуру» before the wizard (BV-33) | `InstrumentSession.add(def?)`: default = the «Моя бандура» preset with a new id and name «Бандура N»; the wizard will pass its own def (critic #12). The page selects the new tab and opens rename | auto (recommended) |
| I3 | «Калібрувати» / «Перекалібрувати» before the wizard | The existing «Калібрування» dialog, for a target bandura: `RecordingRecognizer.openPanel(instrumentId?)` sets `panelTarget` (default the active one); `calibrate(take)` measures against the target's def; `pending` carries `instrumentId` + `name` and the dialog shows «для «…»» from it (critic #4, #9) | auto (recommended) |
| I4 | Delete | Confirm (W10): «Видалити бандуру «…»?», detail «Разом з історією калібрувань. Композиції лишаються в бібліотеці й гратимуть на іншій бандурі.»; for the active one + «Активною стане «…».» (critic #13). Core `deleteInstrument(id)`: one transaction, soft delete (`deletedAt`, rev+1) of the row and its calibrations (rev+1 — their only sync signal); the last live bandura → error. Settings row is **not** rewritten: readers already fall back to the oldest (critic #5). UI: item disabled on the last bandura and while that bandura's calibration is being measured; `remove` clears a `pending` of that id | auto (recommended) |
| I5 | Rename | Core `renameInstrument(id, name)` (critic #2; trims, empty → error, rev+1). Inline `RenameField` in the tab; it moves to `ui/rename-field/`. Duplicate names allowed | auto (recommended) |
| I6 | Strings table | № · «Нота» (string `name`) · «Звучить» (`writtenMidi + transposition` → «фа♯4», new `midiLabel` in the page's wording.ts, critic #7) · «Пресет, Гц» (`referenceHz`) · «Виміряно, Гц» (current calibration, «—» without) · «Відхилення, цент» = 1200·log2(measured / referenceHz) | auto (recommended) |
| I7 | Red deviation threshold | ±15 cents, a named constant in the page's wording.ts (wireframe rows at 18 and 22 cents are red). The dialog keeps its own ±100 acceptance. Colour `--bv-error` | auto (recommended) |
| I8 | Bandura drawing next to the table | Not built (deviation from the wireframe): the drawing is the player's view (highlight, click plays the active bandura); D39 makes it the same for all. Revisit at UI check | auto (recommended) |
| I9 | Calibration history | Rows: date (`formatDate`), source, strings count, tag «поточне» or «Зробити поточним», «Ноти й Гц ▾» expands `№ name Hz` per string. Newest first | auto (recommended) |
| I10 | «Зробити поточним» | Core `setActiveCalibration(instrumentId, calibrationId)`: pins (rev+1); same → no-op; unknown / deleted / other bandura's → error. A new saved calibration clears the pin (as now). On the active bandura the synth plays it at once; on another nothing reloads | auto (recommended) |
| I11 | Tuner column | Not built (BV-35). One column now | auto (recommended) |
| I12 | The «Калібрування» button on the page | Removed; the dialog opens from the tab menu / meta line, and from the recorder row (target = active). The dialog stays hosted on the page | auto (recommended) |
| I13 | Dialog line «Збережених калібрувань: N (діє найновіше)» | Removed (wrong after I10; history is on the page). A successful «Зберегти» closes the dialog; the new row shows as «поточне» (critic #14) | auto (recommended) |
| I14 | Meta line under the tabs | «21 струна · стрій −3 півтони · калібрування 14.12.2026» / «… · не відкалібрована» (plural forms in wording.ts); on a non-active tab also «Зробити активною» (primary) and «Калібрувати» | auto (recommended) |

## Critic objections

15 objections from a critic subagent (no blockers), all accepted:

| # | Objection | Answer |
|---|---|---|
| 1 | `read()` takes torn snapshots across transactions | One core read `banduras()` in a single transaction; session `read()` makes one call |
| 2 | Rename via `saveInstrument` is a lost update once BV-33 edits strings | `renameInstrument(id, name)` |
| 3 | Viewed tab may point at a gone bandura | `requestedId` + computed fallback; spec "delete the viewed tab" |
| 4 | Calibration job outlives its bandura | `pending` carries id + name; `remove` clears it; delete blocked while measuring it |
| 5 | Settings write on delete is redundant | Dropped; calibrations rev+1 stated |
| 6 | ±15 rests on a false "as in the dialog" claim | Kept ±15 (recommended), as a named constant, premise corrected |
| 7 | No midi → «фа♯4» helper | `midiLabel` in the page's wording.ts + spec with transposition −3 |
| 8 | Drawing omission must be a stated deviation | Stated in the status line and the hand-off |
| 9 | Dialog target via a page input is fragile | `panelTarget` in `RecordingRecognizer` |
| 10 | Pin semantics need tests | Listed under Chunk 1 / 2 |
| 11 | Changing `calibrations()` return type | Not changed; `banduras()` carries the data |
| 12 | `add()` not reusable by BV-33 | `add(def?)` |
| 13 | Delete text for the active bandura | Extra detail line |
| 14 | Save closes onto a page with no feedback | Save closes the dialog; row shows «поточне» |
| 15 | Test gaps | Listed per chunk |

## Design

### core/library

| Call | What |
|---|---|
| `banduras()` | one `r` transaction over instruments, calibrations, settings → `{ activeId, items: { def, current: StoredCalibration \| null, history: StoredCalibration[] }[] }`; live only, oldest first; `activeId` with the same fallback as `activeInstrument()`; empty library → `{ activeId: null, items: [] }` |
| `renameInstrument(id, name)` | I5 |
| `deleteInstrument(id)` | I4; tables instruments + calibrations |
| `setActiveCalibration(instrumentId, calibrationId)` | I10 |

`activeInstrument()`, `calibrations()`, `instruments()` stay as they are.

### app/instrument `InstrumentSession`

- `read()` = one `library.banduras()`; state = `{ activeId, banduras }`; `def`, `calibration`, `history` derive from the active item (unchanged public names). The `reads` counter keeps a newer read winning.
- New: `banduras` (signal), `activeId`, `add(def?)` → new id | null, `rename(id, name)`, `remove(id)`, `setCurrentCalibration(instrumentId, calibrationId)`. Each: library call → `read()`; errors → `PlayerSession.error`, false / null. Without a library: `rename` in memory, others → error line.
- `player.setInstrument` only when the active instrument changed (as now: `sameInstrument` equality).

### app/transcription

- `RecordingRecognizer`: `panelTarget` (instrument id) set by `openPanel(instrumentId?)`; `calibrate(take)` uses the target's def (from `InstrumentSession.banduras`), `pending` = `{ fileName, instrumentId, name, result }`; `discardPendingFor(id)` used by `remove`.
- `CalibrationPanel`: no own button (I12); header «Калібрування струн — «name»» from the target / `pending`; I13; closes after a successful save.

### app/pages/instruments

```
instruments/
  instruments.ts/.html/.scss   page: requestedId → viewed, sections, dialog host, error line
  bandura-tabs/                tabs + «⋯» menu + inline rename + «+ Додати бандуру» + meta line
  strings-table/               I6, I7
  calibration-history/         I9, I10
  wording.ts (+ spec)          meta line, plural forms, transposition label, midiLabel, DEVIATION_LIMIT_CENTS
```

## Steps

- [x] Plan + critic (15 objections, all accepted) ✅
- [x] Chunk 1 — core/library: `banduras()`, `renameInstrument`, `deleteInstrument`, `setActiveCalibration`; header. Specs: single-transaction read, fallback active id, delete (+ calibrations rev+1, last → error, twice → error, pinned bandura, rollback), rename (trim, empty, deleted), pin (same no-op, other bandura's, deleted, cleared by save) (code-writer, Sonnet) ✅
- [x] Chunk 2 — app services: `InstrumentSession` on `banduras()` + add / rename / remove / setCurrentCalibration; recognizer `panelTarget` + `pending` id; `RenameField` → `ui/`. Specs: stale read dropped, error keeps state, no-library fallback, pin on non-active does not call `setInstrument`, pin on active rebuilds once, remove clears pending (angular-specialist, Opus) ✅
- [x] Chunk 3 — page: tabs, meta line, strings table, history, dialog wiring (I12, I13), wording. Specs: wording (plurals, midiLabel with −3, deviation), delete the viewed tab, tab switch does not call `setInstrument`, last bandura delete disabled (angular-specialist, Opus) ✅
- [x] Chunk 4 — docs (module headers, `app.ts` map; CLAUDE.md needs no change), review: 498 tests ✅ (1 unidentified failure in the first cold run, 10 reruns green — same as the known flaky one), build 608.56 kB ✅, electron tsc ✅
- [ ] You: UI check ← next. Look at: I8 (no drawing), section width 760 px (no tuner column yet), «Калібрувати» vs «Перекалібрувати» by «has a calibration», «Калібрувати» selects that tab, dialog hint for a non-active bandura
- [ ] Story BV-34 ✅, Linear BV-15 Done

## Execution notes (agent interpretations, for the UI check)

- «Калібрувати» / «Перекалібрувати» depends on whether the bandura has a calibration, not on whether it is active (fits both wireframe examples and `NO_CALIBRATION_TEXT`).
- Choosing «Калібрувати» also selects that tab, so after «Зберегти» the history shown is the calibrated bandura's. «Зробити активною» does not change the selected tab.
- Sections are capped at 760 px (no tuner column, no drawing).
- A tab = `role=tab` button + a sibling «⋯» menu in a `role=presentation` wrapper; no arrow-key navigation between tabs.
- Cents use U+2212 minus, as the dialog does.
- `NO_CALIBRATION_TEXT` now points to «Інструменти» → «⋯» → «Калібрувати»; the dialog hint says a calibration of a non-active bandura sounds once it becomes active.

## Log

| Date | Event |
|---|---|
| 2026-12-17 | Plan drafted; I1–I14 answered with the recommended option |
| 2026-12-17 | Critic: 15 objections (0 blockers, 7 major), all accepted; design revised |
| 2026-12-17 | Chunk 1: core `banduras()` (one read, shared `activeRow()` with `activeInstrument`), `renameInstrument`, `deleteInstrument`, `setActiveCalibration`; 465 tests |
| 2026-12-17 | Chunk 2: `InstrumentSession` on `banduras()` (+ add / rename / remove / setCurrentCalibration, `bandura(id)`; player reloads only when `!sameInstrument`); recognizer `panelTarget`, `pending` hidden once its bandura is gone (no DI cycle); dialog without own button, closes on save; `RenameField` → `ui/`; 479 tests, 608.06 kB |
| 2026-12-17 | Chunk 3: page (`requestedId` → viewed), `bandura-tabs/`, `strings-table/`, `calibration-history/`, `wording.ts`; wording fixes in recognizer and dialog; 498 tests, 608.56 kB (instruments chunk 24.68 kB) |
| 2026-12-17 | Chunk 4: review green; waiting for UI check |
