# BV-14 (story BV-33) — Bandura setup wizard

Status: **done, PR open** · 2026-12-19 · chunks 1–2 merged (PR #14), chunks 3–6 on `feat/bv-14-wizard-ui` (from `main`) · Linear BV-14 · objections: [critic-objections.md](critic-objections.md)

## Goal (story)

Name → pluck each of the 21 strings (D39) → suggested note, editable → table → save the instrument + its calibration.
Done when: launched from «Інструменти» → «Додати бандуру» and when there are no banduras (D37); one string can be re-recorded without starting over; your UI check.

## What exists (verified in code)

- «+ Додати бандуру» calls `InstrumentSession.add()` = a copy of «Моя бандура» named «Бандура N» (I2).
- Calibration today = one take of strings 1 → 21: `calibrateStrings` (`findPlucks` + `measurePitch` ±150 cents around `referenceHz` + spectrum templates) in the DSP worker, in the «Калібрування» dialog (`RecordingRecognizer` + `calibration-panel`); also from the recorder's «Калібрувати за цим записом».
- BV-13: `suggestNotes(hz[], T)` (circular-median offset, clash), `noteName`, `equalTemperedHz`.
- `checkInstrument` checks orders, unique notes, finite Hz — **not** rising notes (critic #10).
- «No banduras» is unreachable today: seed once + the last bandura cannot be deleted; `InstrumentSession` falls back to «Моя бандура».
- Blind pitch (no prior) fails: 10 of 21 strings of `strings-1-21.wav` an octave or two low (critic #1, node).

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| W1 | Appearance | HTML wireframe of the wizard first (this folder, `colors.scss` colours); you approve it before UI code | ✅ user |
| W2 | Recording strings | Per string: «Записати» → take → measured → next string selected; click a row to re-record it | ✅ user |
| W3 | `referenceHz` of a bandura made by the wizard | ET of its note + transposition + the take's offset (`suggestNotes` offset). Replaces N2 for wizard-made banduras | ✅ user |
| W4 | «(Пере)калібрувати» | Goes through the wizard, bandura prefilled | ✅ user |
| W5 | No banduras | Wizard opens itself, cannot be cancelled; unreachable today, tested with an empty fake library | ✅ user |
| W6 | Transposition | Step 1 field, whole semitones, default −3 | ✅ user |
| W7 | After save | The new bandura's tab is shown, not made active | ✅ user |
| W8 | Manual note | A select per row (name + octave); save blocked while notes are not unique and rising (wizard check, not `checkInstrument`) | ✅ user |
| W9 | One-take calibration (critic Q1) | Folded into the wizard: «Заповнити з запису 1 → 21…» (file or last take) fills all rows, any row can be re-recorded. The old dialog goes; the recorder's button opens the wizard for the active bandura with that take | ✅ user |
| W10 | Recalibration and `referenceHz` (Q2) | Kept. Only strings whose note or transposition changed get ET(new note) + the bandura's **existing** offset (circular median of its current references) | ✅ user |
| W11 | Editable in recalibration (Q3) | Name, notes, transposition — yes; a change shows one warning line (compositions remap by note, older calibrations stop fitting) | ✅ user |
| W12 | Older calibrations after a note change (Q4) | Stay in history tagged «інший стрій», no «Зробити поточним»; fits = every stored `presetHz` within ±50 cents of the current `referenceHz` (no schema change) | ✅ user |
| W13 | String far from the layout (Q5) | Auto-detection covers ±5 semitones (±600 cents); further: set its note in the row, record again | ✅ user |
| W14 | Take length (Q6) | Ends 1.6 s after the detected pluck; 6 s without a pluck → «Не почув щипка» | ✅ user |
| W15 | Closing mid-way (Q7) | With measured strings: confirm «Скасувати? Виміряне буде втрачено.», then discard; else close silently | ✅ user |
| W16 | Wizard takes on disk (Q8) | No, memory only | ✅ user |
| X1 | Pitch prior | Search around a prior, never blind: new/changed note → ET(row note, T) ±600 cents (row note = layout note of «Моя бандура» until set); unchanged note in recalibration → `referenceHz` ±150 (today's path) | critic #1 |
| X2 | Pluck detection | Ignore the first 0.15 s; a pluck = flux ≥ k × the take's median and RMS 0.2–0.6 s after ≥ 12 dB over the RMS before; a second peak within 6 dB → «Два щипки — перезапишіть»; «Щипніть» shown only after the audio context runs | critic #7 |
| X3 | Shared code | `pitchAt` / `templateAt` extracted from `calibrate.ts`; `calibrateStrings` rebuilt on them; its existing specs stay unmodified | critic #8 |
| X4 | Calibration built at save | `calibrationFromStrings(def, measured[])` from the final def (`presetHz`, `cents` vs final `referenceHz`); one sample rate for all takes; ±100-cent check does not block; rows > 50 cents from their note flagged «Перестройте струну й перезапишіть» | critic #3, #13 |
| X5 | One save | core/library `saveBandura(def, calibration, sourceName)`: one `rw` transaction (new id → rev 1, known → rev + 1, calibration appended and current, pin cleared); `InstrumentSession.saveBandura` with one read | critic #4 |
| X6 | Microphone | Wizard service provided in the dialog component (dies with it); playback paused when recording starts; device locked after the first take («Почати спочатку» to change); device list refreshed after permission; Escape / close / route change release the mic. The rail recorder cannot run at the same time (other route) | critic #11 |
| X7 | Transposition changed after takes | Suggestions and priors recomputed; rows whose prior moved > 600 cents marked for re-record | critic #16 |
| X8 | Stored fields | `CalibratedString.onset` = seconds into that string's take (documented); `sourceName` = the file name when filled from one take and no row re-recorded, else «Майстер» | critic #17 |
| X9 | Leftovers | `InstrumentSession.add()` without a def removed (wizard is the only caller); `empty` signal added for W5 | critic #19, #20 |
| X10 | Fifth below in the ±600 search (found in chunk 1) | `measurePitch` with a window > 150 cents subtracts the log magnitude half-way between partials ((k − ½)·f, k ≥ 2); ±150 path unchanged | chunk 1 (data) |
| X11 | «Two plucks» rule (chunk 1 reading of X2) | Another flux peak ≥ 0.6 s away, flux ≥ ½ of the pluck, level within 6 dB → `two-plucks`; quieter second plucks ignored by design (48/60 mixes flagged); a wrong Hz then surfaces as a duplicate note in `checkNotes` | chunk 1 (data) |
| X12 | Mixed sample rates (file + mic takes) | `calibrationFromStrings` interpolates every template onto the first take’s grid (as `templateMatrix` does) instead of rejecting | ✅ auto-picked recommended, chunk 3 |
| X13 | UX choices of the wireframe (17, marked «UX choice» in [wireframe.html](wireframe.html)) | All as drafted | ✅ user 2026-12-19 |

## Design

**core/instrument/notes** — `checkNotes(writtenMidi[])` (unique, strictly rising, MIDI 24–96; Ukrainian messages naming both strings), `referenceHz(writtenMidi, T, offsetCents)` (W3, W10), `layoutPrior(order, T)` (X1).

**core/recognition/recording/calibration** — `pitchAt(x, sr, onset, end, priorHz, searchCents)`, `templateAt(x, sr, onset)` (X3; `measurePitch` gains `searchCents`, default 150); `measureString(x, sr, priorHz, searchCents)` → `{ kind: 'ok', onset, hz, template, grid, sampleRate } | { kind: 'no-pluck' | 'two-plucks' }` (X2; W14's end is the caller's); `calibrationFromStrings(def, measured[])` (X4).

**core/library** — `saveBandura` (X5); `calibrationFits(def, cal)` → history items carry `fits`; `setActiveCalibration` rejects a non-fitting one (W12).

**app** — DSP job `measure-string`; `BanduraWizard` (provided in the dialog): mode `new | recalibrate(id)`, step, name, T, device, 21 rows `{ note, noteSource: layout | suggested | manual, take state, measured }`, re-record, fill from a 1 → 21 take (existing `calibrate` job), save. `BanduraWizardDialog` per the wireframe. Launch points: «+ Додати бандуру», «(Пере)калібрувати» in the tab «⋯» and meta line, the recorder's calibrate button (with its take), W5.

## Steps

- [x] ✅ Wireframe ([wireframe.html](wireframe.html)) approved with all 17 UX choices (2026-12-19)
- [x] ✅ Chunk 1 — 21/21 strings < 1 cent (prior ±5 semitones too), chords parity 99.2 %, k = 6; wide search gained an inter-harmonic term (fifth-below error on s20) — core recognition + notes: X3 extract, `measureString`, `calibrationFromStrings`, `checkNotes`, `referenceHz`, `layoutPrior`. Specs: existing ones unmodified; cuts of `strings-1-21.wav` on hop multiples → Hz < 1 cent, templates cosine ≥ 0.999; transcription parity on `chords.wav` (≥ 98 % same onsets ±1.5 ms) with the wizard calibration vs `calibrateStrings`'; silent take, two plucks, pluck at 2.8 s; prior shifted ±5 semitones passes; 50 Hz hum on string 1; suggestions = MY_BANDURA notes; `referenceHz` = ET + −31.1 (code-writer, Opus)
- [x] ✅ Chunk 2 — library `saveBandura` (one tx, returns {instrument, calibration}), `calibrationFits` (±50 cents), history `fits`, `setActiveCalibration` guard (pickCalibration unchanged); `InstrumentSession.saveBandura` + `empty`; «інший стрій» tag in the history; 591/591 specs, build 636.88 kB, electron tsc green (code-writer, Sonnet)
- [x] ✅ Chunk 3 — `measure-string` job, `core/bandura-wizard` (`wizardTable`, `wizardBandura`, `watchTake`), `BanduraWizard` service + `WIZARD_IO`, X12, `oneTakeStrings`; 627/627 specs, build 636.90 kB, electron tsc green — DSP job `measure-string` + `BanduraWizard` service + specs (mic release, device lock, re-record one row, T change, save disabled until valid, recalibration keeps `referenceHz`) (angular-specialist, Opus)
- [x] ✅ Chunk 4 — `BanduraWizardDialog` (3 step components, lazy chunk 48.60 kB), `WizardLauncher` (W5 auto-open, leave guard `canDeactivate`), «+ Додати бандуру» / «(Пере)калібрувати» → wizard, W7 tab after save, menu text-trigger look; 642/642 specs, build 641.92 kB, electron tsc green (angular-specialist, Opus)
- [x] ✅ Chunk 5 — calibration panel + recognizer calibrate/pending/panel removed, recorder button and the open dialog's «Калібрувати» → wizard (active bandura), `NO_CALIBRATION_TEXT` reworded, `InstrumentSession.add()` removed, «Відкрити файл…» error shown in the wizard, audio smoke drives the wizard; 631/631 specs, build 639.50 kB, electron tsc green (angular-specialist, Sonnet)
- [x] ✅ Chunk 6 — docs: module headers, stories.md, N2 note in banduras plan; review: all specs, build, electron tsc (doc-writer, Sonnet): headers current, `core/instrument` + `dsp-client` headers fixed, CLAUDE.md, stories.md BV-33 🔄, banduras N2 note; 631/631, 639.50 kB, electron tsc green
- [x] ✅ You: UI check with a bandura and with `strings-1-21.wav` (passed 2026-12-19)
- [x] ✅ PR #15 to main (2026-12-19)
- [x] ✅ Linear BV-14 Done (2026-12-19, before merge)

## Log

| Date | Event |
|---|---|
| 2026-12-18 | Plan v1 from code reading; W1–W8 open |
| 2026-12-18 | W1–W8 answered: all recommended except W4 (recalibration through the wizard) |
| 2026-12-18 | Critic: 2 blockers (blind pitch fails on 10 of 21 strings — octave errors; W4 unresolved), 9 major, 9 minor; Q1–Q8 for the user |
| 2026-12-18 | Q1–Q8 → W9–W16 (recommended); objections → X1–X9; final plan v2, 6 chunks; wireframe + chunk 1 started |
| 2026-12-18 | Wireframe drafted: [wireframe.html](wireframe.html) |
| 2026-12-18 | Chunk 1 done: `pitchAt`/`templateAt` (X3), `measureString` (k = 6, two-plucks = flux ≥ ½ and level within 6 dB), `calibrationFromStrings`, `checkNotes` (returns `{orders, message}`), `referenceHz`, `layoutPrior`; ±600 search adds an inter-harmonic penalty (±150 path unchanged). 580/580 specs, build, electron tsc green |
| 2026-12-18 | Chunk 2 done: `saveBandura` / `calibrationFits` / `fits` in history / `setActiveCalibration` guard, `InstrumentSession.saveBandura` + `empty`, tag «інший стрій» (W12). +11 specs: 591/591, build, electron tsc green |
| 2026-12-19 | Wireframe and its 17 UX choices approved as drafted; chunks 3–6 committed one by one (no push) |
| 2026-12-19 | Branch: PR #14 (chunks 1–2) merged; chunks 3–6 on `feat/bv-14-wizard-ui` from `main` |
| 2026-12-19 | Chunk 3 done. Choices beyond the plan: note source `stored` (recalibration at the stored T keeps stored notes, suggestions apply once T changes); X7 compares the prior of the row's expected note; fill rows the one-take checks reject stay «не записано», counts in `fillReport`; fill ignores hand-set notes; after an ok take the selection moves to the next unmeasured row (wraps); choosing the suggestion clears ✎; «Зупинити» measures what was recorded |
| 2026-12-19 | Chunk 4 done. Beyond the wireframe: step-1 help lines in all modes; locked mic tooltip «Змінити — «Почати спочатку» на кроці 2»; «Обробляю…» while a take is measured; «Записати ще раз» on any recorded row; fill banner hint only when < 21 measured; W11 line for several strings / T («⚠ Змінено ноти (струни 3, 12) і стрій. …»). Found: a «Відкрити файл…» error lands on the page behind the dialog → chunk 5; leaving /instruments while the dialog is still loading reopens it on the next visit (accepted) |
| 2026-12-19 | Chunk 5 done. `add(def)` removed too (no real caller); `saveCalibration` kept (specs only). Audio smoke: wizard fill from `strings-1-21.wav` → 21/21 measured, saved; its next step «Запис…» fails — the smoke looks in the rail, the button moved into the «Відкрити» dialog in BV-6 (same for the scan smoke's «Скан…») → tech debt, not BV-14 |
