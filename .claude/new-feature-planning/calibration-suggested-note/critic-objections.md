# BV-13 plan v1 — critic objections

Against [plan.md](plan.md) v1, checked on the code and on `spikes/recording-transcribe/out/calibration.json` (node, 2026-12-18).

## 1. blocker — A plain median of "cents vs nearest ET" wraps at ±50 and breaks on a slightly flatter take

- S2 / `suggestNotes` (plan.md:25, :35): the offset is the median of per-string cents vs equal temperament. In blind mode the written note is unknown, so the only computable value is cents vs the *nearest* ET note, which lies in [−50, +50).
- On the real take this median is **−28.1**, not the −31 in the plan (plan.md:16). The −31 is the median vs the *stored* notes (`written + T`), which a blind function cannot know. Strings 1 (−76 → +24) and 21 (−51 → +49) already wrap.
- With −28.1, string 1 lands at −47.9 cents after the offset: 2 cents from flipping. If you lower every Hz of the same take by a few cents (the bandura drifting flat):
  - −5 cents: median −22.3 → string 1 becomes C♯ (20/21 right).
  - −20 cents: median +4.5 → 8 strings right and 13 one semitone low. The result is mixed, and every note is still unique, so no `clash` flags it.
- Fix: use a **circular median** (the offset o in [−50, 50) that minimises Σ|wrap(rᵢ − o)|; a 0.1-cent scan is fine). This is still "median" (Q2). On the real take it gives −31.1, the smallest margin is 5.6 cents, and the result is consistent across shifts of −15…+20: all 21 right, or all shifted by exactly one semitone once the whole bandura is more than 50 cents off. That shift is inherent, because the transposition is the anchor. Record in the plan that S2 means the circular median, and why.

## 2. major — The test plan cannot detect objection 1

- Chunk 1 (plan.md:51) and chunk 2 (:52) assert "spike Hz → MY_BANDURA notes" on one take. With the plain median, that test passes by 2 cents.
- Fix: in chunk 1, add a detune sweep that is cheap and needs no WAV: spike Hz × 2^(c/1200) for c ∈ {−15, −10, −5, +5, +10, +20}. Expect the same 21 notes.
- Fix: also add
  - a round trip, `suggestNote(equalTemperedHz(m, T), T).writtenMidi === m`, for T ∈ {0, −3, +2} and m over the preset;
  - a wrap case: offsets near ±50 (values split −48 / +48 must give an offset near ±50, not 0);
  - null Hz entries, including an even count of defined values;
  - tie rounding at exactly .5 (`Math.round(−0.5)` is −0, rounding toward +∞). Choose a rule and state it.
- "Same Hz as now" is already enforced by `recording.spec.ts:60-65` (< 1 cent vs the spike) and by `:88-94` (`again.strings toEqual result.strings`). The plan should say these stay **unmodified**, not loosened. Its new "blind = referenced" check only tests the blind path.

## 3. major — Blind mode is scope creep, and its API cannot serve the wizard

- BV-32's "Done when" (stories.md:149-152) is the nearest note per pluck plus the same Hz. Blind measurement is not in it. Q1–Q3 did not approve it either.
- `calibrateStrings(x, sr, instrument, {reference:'blind'})` (plan.md:41) still needs an `Instrument`. `createInstrument` runs `checkInstrument` (index.ts:47, check.ts:23-29), which needs 21 unique written notes. The DSP job also carries a checked `InstrumentDef` (protocol.ts:10, run-job.ts:11).
- A new bandura in the wizard has no notes, so the caller would have to invent a dummy def. In blind mode `name`, `presetHz`, `cents`, `ok`, the ±100 problem texts ("від пресета") and `CalibratedString.presetHz/cents` (model.ts:20-24) would all be meaningless.
- BV-33 also wants "re-record one string without starting over" (stories.md:158). That is a per-pluck measurement, not a 21-pluck take through `findPlucks`, so the blind API will be shaped by the wizard's design, which does not exist yet.
- Fix: drop blind mode from BV-13, and move "blind `measurePitch` + how the wizard measures" to BV-14's plan. Keep `suggestNotes(hz[], transposition)` free of any `Instrument`, so the wizard can call it on whatever Hz it collects.
- If you keep blind mode anyway:
  - Make it a separate chunk with its own user approval.
  - Expose a function that takes only a segment (no `Instrument`).
  - Account for 50 Hz mains hum: the coarse search starts at exactly 50 Hz, a harmonic comb of hum fits it, and a deeper-tuned bandura's bass sits below 59 Hz.
  - Account for octave-down (f/2) errors on the top strings, where partials 5–8 are near the noise floor (calibration.json string 7: −41 to −67 dB). The guard in plan.md:40 is aimed there, but has no test beyond one take.

## 4. major — S3's flats-only names clash with spelling the code already has

- The code already has three spellings, all D-minor-friendly with sharps for F♯, C♯ and G♯:
  - `src/core/score/model/spelling.ts:3-6` `spell()`;
  - `src/app/pages/instruments/wording.ts:13` `PITCH_CLASS` (`до♯`, `фа♯`, `соль♯`), which feeds «Звучить» (Sounds) in `strings-table.ts:39`;
  - `src/app/text/pitch-name.ts`.
- S3 adds a fourth scheme that writes F♯ as «соль♭» and C♯ as «ре♭». The same app would then show «фа♯» on one page and «соль♭» in the calibration dialog. For a bandura retuned to G or D major (F♯, C♯), «соль♭» / «ре♭» also read wrong.
- Fix: build `noteName` on core `spell()` for the pitch class: B♭ and E♭ stay flats, so «сі♭» as in the preset holds. Apply the case rule (MIDI < 48 capitalised, which matches `my-bandura.ts:11-13`) on top. Confirm with the user that "flats, not sharps" meant «сі♭ not ля♯», not «соль♭ not фа♯». core/instrument → core/score is an allowed core-to-core import.

## 5. minor — Names have no octave, so the "differs" mark must compare writtenMidi

- The preset repeats «ре» for MIDI 50, 62, 74 and 86 (`my-bandura.ts:14,17,24,32`), and other names repeat too.
- An octave-wrong suggestion would show the same text as the stored note. plan.md:46 says "when it differs from the string's stored note", which is ambiguous.
- Fix: compare `suggested.writtenMidi` with the string's stored `writtenMidi` (O15: by number, not spelling). When they differ, show the octave too, for example with `midiLabel`. `MeasuredString` has no `writtenMidi` today (calibrate.ts:14-27), so add it (the stored one) next to `suggested`, or let the panel read it from the bandura def.

## 6. minor — The «Нота» header duplicates the meaning of «Струна»

- The panel's «Струна» (String) column already shows the stored note name `s.name` (calibration-panel.html:51,57).
- A new «Нота» (Note) column next to it reads as a second copy. On the «Інструменти» page, «Нота» means the stored name (`strings-table.ts:17`).
- Fix: ask the user for the label, for example «Пропонована нота» (Suggested note), or show it only when it differs. Per CLAUDE.md, UI text and visuals are the user's call. Say how `clash` is shown, or say that it is not shown in BV-13.

## 7. minor — State the data and compatibility boundaries explicitly

- `MeasuredString` is never stored: only `RecordingCalibration` / `CalibratedString` reach Dexie, and the panel holds `pending` in memory (recording-recognizer.ts:13-17). So `suggested` needs no migration and no `CALIBRATION_VERSION` bump.
- Fix: write that down, and that `CalibratedString` does **not** get `suggested`.
- Fix: say that `suggested` is computed in `calibrateStrings` after all 21 Hz are known, from `instrument.transposition`, and is null for every row when plucks are fewer than 21.
- Structured clone across the worker handles a `{…} | null` field, so the worker needs no change.

## 8. minor — API details to settle in chunk 1

- Return the offset as well: `suggestNotes(...) → { offsetCents, notes }`. The wizard and the tuner (BV-35 "nearest string") will want "the bandura is −31 cents flat overall".
- Put `suggestNote` next to `equalTemperedHz` (index.ts:89-91), or move both into `notes/`, so A4 = 440 and the sign convention (`sounding = written + T`, index.ts:90; `written = sounding − T`, plan.md:34) live in one file.
- Collision rule: rounding is monotone, so with rising Hz only adjacent equal notes can collide (for example the semitone pairs ля / сі♭ at strings 11–12 and 18–19). Spell out that "keep the closer" means the smaller |cents| after the offset, and add a test.

## 9. minor — Chunking and docs

- If blind mode goes (objection 3), chunk 2 shrinks to wiring `suggested` into `calibrateStrings` plus one wav assertion. Merge it into chunk 1 (core, Sonnet). That leaves two chunks: core and UI. This also matches the story's `agent:sonnet` (stories.md:148).
- Each chunk updates its own module header: `core/instrument/index.ts` in chunk 1, and `core/recognition/recording/index.ts` and `calibrate.ts` in the core chunk. Don't leave core headers to the angular-specialist in chunk 3.
