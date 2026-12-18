# BV-14 wizard — critic objections to plan v1

2026-12-18 · on [plan.md](plan.md) · W1–W8 treated as fixed. Paths are repo-relative. "Checked with node" means the repo's
own core code bundled with esbuild and run on `inputs/recordings/strings-1-21.wav` (scripts were throwaway, not in the repo).

Count: **2 blockers, 9 major, 9 minor**.

## Objections

1. **Blocker: the blind pitch search fails on the real take.** plan.md:25 proposes a "coarse harmonic search 55–1300 Hz, then the ±150-cent refine, octave guard". Checked with node: `measurePitch`'s own harmonic-sum score (`calibration/measure-pitch.ts:36-49`: 8 partials, log magnitude) over 55–1300 Hz on the 21 plucks of `strings-1-21.wav` gave **10 of 21 strings one or two octaves low** (s9, s11, s13, s14, s16, s17: −1200 c; s18–s21: −2400 c). The bandura's sympathetic strings fill the odd partials of f/2 and f/4. An unspecified "octave guard" would carry the whole feature.
   **Fix:** don't do a blind search. Search around a prior:
   - New bandura: the prior per string is the default layout note (`MY_BANDURA.strings[i].writtenMidi`) at the step-1 transposition (`equalTemperedHz`), searched ±600 cents. Checked with node: with the prior shifted by −3…+5 semitones from the truth there were 0 errors, using a ±700-cent window. At −5 semitones and ±700 cents the window reaches the sub-octave and 2 strings fail, so the window has to stay under 1200 − |shift|. ±600 cents allows a string to be up to ±5 semitones from the prior.
   - Recalibration (W4): the prior is the string's `referenceHz`, searched ±150 cents. This is exactly today's `calibrateStrings` path.
   - A string further off the prior: the user sets its note in the row first (W8), then records it again with that note as the prior (Q5).

2. **Blocker: W4 is unresolved and no chunk covers it.** plan.md:21 defers "what happens to today's dialog and the recorder's «Калібрувати за цим записом»" until after the critic, but the chunks (plan.md:48-50) are already fixed without it. Code that depends on the answer:
   - `CalibrationPanel` with «Відкрити запис струн…» (`calibration-panel.html:23`) and «Узяти останній запис»
   - `RecordingRecognizer.calibrate / pending / panelOpen / panelTarget / saveCalibration` (`recording-recognizer.ts:70-154`) and the `calibrate` DSP job (`dsp/protocol.ts:10`)
   - `Recorder.calibrateFromTake` (`recorder.ts:150-156`)
   - `BanduraTabs.calibrate` (`bandura-tabs.ts:50-53`) and the `deleteBlock` that reads `recognizer.busy() === 'calibrate'` (`bandura-tabs.ts:39-44`)
   - `NO_CALIBRATION_TEXT` (`recording-recognizer.ts:22-23`), which tells the user to record or open a take of strings 1 → 21, and the dialog hint text
   - `audio:open` with purpose `'calibration'` (`electron/main.ts:150`)

   With W2(a) only, `strings-1-21.wav` can no longer calibrate anything in the app. Then the UI check, and any later debugging, needs a bandura at hand.
   **Fix:** settle Q1. Then add a chunk "W4 migration": the dialog is removed or folded in, the recorder button opens the wizard (active bandura, last take), new texts, the dead recognizer code is removed and specs are updated.

3. **Major: `calibrationFromStrings(instrumentId, measured[])` cannot compute what a calibration stores.** `CalibratedString.presetHz` and `cents` are measured against `referenceHz` (`calibration/calibrate.ts:70-72`, `calibration/model.ts`). With W3 and W8, `referenceHz` is known only after step 3: the notes are edited, and the offset comes from all 21 strings.
   **Fix:** `calibrationFromStrings(def, measured[])` runs at «Зберегти» from the final def. Per string, `measured` keeps only `{hz, template, grid, sampleRate}`. State whether the ±100-cent check (`MAX_CENTS_FROM_PRESET`, `calibrate.ts:8`) applies to a manually set note. Recommended: it doesn't block, but rows more than 50 cents off are flagged (see 13).

4. **Major: saving takes two transactions and two player rebuilds.** plan.md:28 saves with `InstrumentSession.add(def)` and then `saveCalibration(cal)`. If the second call fails, the library has a bandura with no calibration that nobody intended. For W4, the def update (`saveInstrument` replaces the whole row, `core/library/index.ts:547-557`) and `saveCalibration` (`:520-532`) are again separate, so a bandura can end up with new notes and the old calibration. Each call re-reads and may call `player.setInstrument` (`instrument-session.ts:140-149, 184-188`). On the active bandura that rebuilds the player twice.
   **Fix:** a new core/library operation `saveBandura(def, calibration, sourceName)`: one `rw` transaction over instruments + calibrations, def validated, new id → rev 1 / known → rev+1, calibration appended, pin cleared. It is used for both new and recalibration. Add `InstrumentSession.saveBandura(...)` with one read. Specs: rollback when the calibration's `instrumentId` ≠ `def.id`, and on a deleted id.

5. **Major: W3 on recalibration makes the reference drift.** If recalibration recomputes `referenceHz` = ET + this take's offset, the reference follows the instrument every time. That breaks banduras critic #1 ("recalibrations cannot drift", `banduras/plan.md:23`). It also moves the BV-35 tuner target: a bandura that went 20 cents flat recalibrates to "in tune". The strings table's deviation column would read ~0 for any overall detune.
   **Fix:** on recalibration keep `referenceHz`. Only strings whose note or transposition changed get ET(new note) + the bandura's **existing** offset (`suggestNotes(def.referenceHz).offsetCents`, the circular median of its current references). Record in the decisions that W3 replaces N2 (`banduras/plan.md:48`) for banduras made by the wizard (Q2).

6. **Major: calibration history stops matching after a note or transposition change.** Calibrations are keyed by `stringId` only. `createInstrument` plays a calibration's Hz whatever note the string now has (`core/instrument/index.ts:60-61`), and `pickCalibration` / «Зробити поточним» accept any of the bandura's rows (`library/instruments/rules.ts:37-40`). After the wizard moves s12 from сі♭ to сі, pinning an older calibration plays s12 a semitone off, and the strings table shows it red.
   **Fix:** no schema change is needed, because each calibration already stores `presetHz` per string. A calibration is compatible when every `presetHz` is within ±50 cents of the current `referenceHz`. Incompatible history rows get a tag (e.g. «інший стрій» (other tuning)) and no «Зробити поточним». `setActiveCalibration` rejects them. Specs in core/library (Q4).

7. **Major: "no pluck", a late pluck and two plucks are not handled.**
   - No pluck: `findPlucks(x, sr, 1)` always returns the strongest local maximum (`calibration/find-plucks.ts:12-22`), even in silence, so a missed pluck yields a confident wrong Hz.
   - Late pluck: a fixed 3 s window (W2) with a pluck at 2 s leaves 0.8 s instead of the 1.3 s pitch window (`calibrate.ts:66-70`). Past ~2.75 s there is nothing to measure.
   - Mic start: `startRecording` opens getUserMedia + an AudioContext + `addModule` for every take (`core/recording/index.ts:87-135`), so the take starts later than the click suggests.
   - Two plucks: picking the strongest silently ignores a second one.

   **Fix:**
   - A pluck needs flux ≥ k × the take's median flux, and RMS 0.2–0.6 s after it at least 12 dB above the RMS before it.
   - Peaks in the first 0.15 s are ignored.
   - The UI says «Щипніть» only after `ctx.resume()`.
   - The take ends 1.6 s after the detected pluck, or at a 6 s timeout with «Не почув щипка» (Q6).
   - A second peak within 6 dB of the first gives «Два щипки — перезапишіть».

8. **Major: a parallel implementation instead of shared code.** `measureString` would copy the pitch window, `measurePitch` and the template code from `calibrate.ts:66-109`, and the "cut take" test would then compare two copies.
   **Fix:** extract `pitchAt(x, sr, onset, end, prior, searchCents)` and `templateAt(x, sr, onset)` from `calibrate.ts`, and rebuild `calibrateStrings` on them. The existing checks (`recording.spec.ts:53-101`) stay unmodified and guard the refactor. `measureString` = pluck detection (7) + the same two functions.

9. **Major: the test plan proves less than it claims.**
   - Cutting `strings-1-21.wav` does not reproduce a real take: the previous strings still ring, and there is no mic start-up and no late pluck. Checked: `findPlucks` on cuts with 0.2 / 0.5 / 1.0 s before the pluck finds all 21 plucks.
   - Templates are not bit-equal unless the cut falls on a multiple of 256 samples: STFT frames are aligned to the take start (`signal/stft.ts:56-75`) and the onset is rounded to ms.
   - Equal templates are not the goal anyway. Transcription is.

   **Add:**
   - (a) Cuts on hop multiples, Hz < 1 cent, templates cosine ≥ 0.999.
   - (b) **Transcription parity:** `chords.wav` with the wizard calibration vs the `calibrateStrings` one gives ≥ 98 % of the same onsets (±1.5 ms), like `sameAsSpike`.
   - (c) Negative cases: a silent take, two plucks, a pluck at 2.8 s, a prior shifted ±5 semitones (passes) and ±6 (needs a manual note).
   - (d) Suggestions from the cut takes = the `MY_BANDURA` notes, and `referenceHz` (W3) = ET + offset −31.1.
   - (e) App specs: the mic is released on Escape / close / route change; device lock; re-recording a row changes only that row; save stays disabled until 21 strings are measured and valid; a recalibration save with unchanged notes keeps `referenceHz`.

10. **Major: W8's claim about `checkInstrument` is wrong.** plan.md:41 says save is blocked while notes are "not unique and rising (`checkInstrument`)". `checkInstrument` checks orders, unique notes and finite Hz only (`core/instrument/check.ts:17-27`), not that notes rise. Adding a rising rule there would also apply to every stored row on read (`createInstrument` throws on a failed check).
    **Fix:** a wizard-level check `checkNotes(notes)` (unique, strictly rising by order, MIDI in range) with Ukrainian messages that name both strings. Leave `checkInstrument` unchanged. Drop `aboveHz` from `measureString` (plan.md:25): it couples measuring to recording order and blames the wrong row after an octave error. Rising is checked on the table and marks both rows.

11. **Major: the microphone lifecycle is not specified.**
    - `PlayerSession` is root and keeps playing on «Інструменти», so the synth goes into the mic. Pause it when step 2 starts, as `Recorder.start` does (`recorder.ts:88`).
    - Device: lock it after the first take. A change mid-way means a different sample rate and a different mic response, and the templates are only consistent with one device. Offer «Почати спочатку» (Start over) to change it.
    - Device labels are empty until permission is granted (`core/recording/index.ts:37, 83`), so step 1's select shows «Мікрофон N». Refresh the list after the first take.
    - The dialog's `cancel` event (Escape) must cancel the session.
    - The rail recorder cannot record at the same time: `/instruments` is a separate route and the composition page is destroyed (`app.routes.ts:6-9`). Say so in the plan instead of handling it.

    **Fix:** the wizard service is provided **in the dialog component**, not root, so the mic and the takes die with it. Specs for each point.

12. **Major: chunks and agents don't match the work.** There is no chunk for: the library operation (4, 6; core → code-writer), the W4 migration (2), and docs (the module headers of `core/recognition/recording`, `core/library`, `instruments.ts`, `app.ts` map; previous plans had a docs chunk). Chunk 3 (Sonnet) is the riskiest UI: a per-frame meter, a take state machine, re-recording, validation, two modes (new / recalibrate). Use Opus or split it. Core chunk 1 does not depend on the wireframe (W1) and can run in parallel.
    **Fix:** chunk 1 core (pitch / template extract, `measureString`, `calibrationFromStrings`, `checkNotes`, tests 9a–d) · chunk 2 library `saveBandura` + compatibility rule · chunk 3 worker job + wizard service · chunk 4 dialog (Opus) · chunk 5 W4 migration · chunk 6 docs + review.

13. **Minor: a manually set note far from what was measured.** The row keeps a Hz that is a semitone off its note, and the synth plays it (calibration = "sounds as measured"). Flag rows more than 50 cents from their note: «Перестройте струну й перезапишіть» (Retune the string and record again).

14. **Minor: ranges disagree.** W8 allows written MIDI 28–96. The planned search was 55–1300 Hz sounding, with any transposition (W6). With 1, take the search range from the prior. Clamp the select to what a prior can reach, or say that the extremes are manual-only.

15. **Minor: mains hum.** Checked with node: 50 / 100 / 150 Hz hum up to −36 dB below the take's peak changes nothing with the prior window. String 1's window (~42–84 Hz) does contain 50 Hz. Add one spec with synthetic hum on string 1. Nothing more is needed.

16. **Minor: a transposition change after step 2 must recompute the suggestions** (`suggestNotes(hz, T)`) **and the priors.** Rows whose new prior is more than 600 cents away are marked for re-recording.

17. **Minor: stored calibration fields.** `CalibratedString.onset` ("seconds into the calibration take", `calibration/model.ts:24-25`) becomes per-take: document it. `sourceName` needs a wizard value, e.g. «Майстер · 21 запис» (Wizard · 21 takes), shown in the history. Takes are not saved to disk (Q8).

18. **Minor: closing mid-way.** Close or Escape after any measured string asks first («Скасувати? Виміряне буде втрачено.» (Cancel? What was measured will be lost)) via `Confirm`. Without measured strings it closes silently.

19. **Minor: the W5 trigger cannot see an empty library.** `InstrumentSession` replaces an empty library with `FALLBACK` (`instrument-session.ts:17, 157`). Add an `empty` signal. The trigger must navigate to the lazy `/instruments` route, and the wizard cannot be cancelled in that state: otherwise the app runs on an unstored «Моя бандура» and every library call fails `liveInstrument`. Test it with an empty fake library, even though it is unreachable today.

20. **Minor: decision and documentation upkeep.** W3 overrides N2 (5). `InstrumentSession.add()` without a def (I2) becomes unused once «+ Додати бандуру» opens the wizard: remove it or keep it for tests, and say which. On the active bandura, a note change remaps compositions by `writtenMidi`, and manual strings stay on their ids (N11). Step 3 shows one warning line when notes differ from the stored ones.

## Questions for the user

| # | Question | Recommended |
|---|---|---|
| Q1 | The one-take calibration (dialog, «Відкрити запис струн…», recorder «Калібрувати за цим записом») under W4 | Fold it into the wizard. Step 2 gets «Заповнити з запису 1 → 21…» (Fill from a 1 → 21 take: file or last take), which fills all rows; any row can then be re-recorded. The old dialog is removed, and the recorder button opens the wizard for the active bandura with that take. This keeps `strings-1-21.wav` usable for checks. Alternatives: remove the path entirely, or keep both UIs |
| Q2 | Does recalibration move `referenceHz` (the tuner's target) to the new take? | No. Keep it; only strings whose note or transposition changed get new references, at the bandura's existing offset |
| Q3 | In recalibration, are name, notes and transposition editable? | Yes, prefilled per W4. A note or transposition change shows a warning (compositions remap, older calibrations become incompatible) |
| Q4 | Older calibrations after a note or transposition change | Keep them in history, tagged «інший стрій», without «Зробити поточним». Alternatives: delete them, or allow anyway |
| Q5 | A string more than ±5 semitones from the default layout note | Set its note in the row, then record it again. Auto-detection covers ±5 semitones |
| Q6 | Recording window (detail of W2a) | Ends 1.6 s after the detected pluck, 6 s timeout with «Не почув щипка». Alternative: fixed 3 s as in W2 |
| Q7 | Closing the wizard mid-way | Ask, then discard. Alternative: keep a draft in memory until the app closes |
| Q8 | Save the 21 wizard takes as WAV files («Записи» folder)? | No, memory only |
