# BV-13 (story BV-32) — Calibration: suggested note per string

Status: **done** · 2026-12-18 · branch `feat/bv-13-suggested-note` (from `main`) · Linear BV-13 · objections: [critic-objections.md](critic-objections.md)

## Goal

- For each pluck of a calibration take: the nearest written note in the bandura's tuning, with the instrument's transposition (D37).
- Tests on `strings-1-21.wav` give the same Hz as now: `recording.spec.ts` checks at `:60-65` and `:88-94` stay **unmodified**.
- `suggestNotes` takes plain Hz, no `Instrument`, so the BV-14 wizard can call it on whatever it measures.

## Finding that shapes the design

On the real take (`spikes/recording-transcribe/out/calibration.json`, «Моя бандура», T = −3), naive rounding gets strings 1 and 21 wrong; the bandura is ~31 cents flat overall. A plain median of "cents vs nearest note" wraps at ±50 (−28.1 on this take, string 1 two cents from flipping; a take 5 cents flatter → 1 miss, 20 cents flatter → 13 misses). A circular median gives −31.1 and all 21 right across −15…+20 cents of drift (critic #1; re-checked with node at 0 / −5 / +15).

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| S1 | Show the suggestion in the calibration panel now, or core only | Now: a read-only column | ✅ user (Q1) |
| S2 | Global offset of the take | Median, computed **circularly**: the offset o ∈ [−50, 50) minimising Σ\|wrap(rᵢ − o)\| over per-string cents vs nearest ET note (A4 = 440), 0.1-cent scan | ✅ user (Q2) + critic #1 |
| S3 | Case of note names | As «Моя бандура»: MIDI < 48 capitalised («Ре», «Соль»), others lower case | ✅ user (Q3) |
| S4 | Accidentals | The app's existing spelling `core/score` `spell()`: B♭, E♭ flats; F♯, C♯, G♯ sharps («сі♭», «фа♯»), as on the «Інструменти» page | ✅ user (recommended, critic #4) |
| S5 | Blind pitch measurement (no reference Hz) | Out of BV-13; moves to BV-14's plan, shaped by the wizard (per-string re-record) | ✅ user (recommended, critic #3) |
| S6 | Column label and marks | «Пропонована нота» (Suggested note); when it differs from the stored note (by `writtenMidi`): name + octave (`midiLabel`) and «≠»; a clash: «?» with a tooltip | ✅ user (recommended, critic #5, #6) |
| S7 | Collision of two adjacent strings on one note | Keep the one with smaller \|cents\| after the offset; the other gets `clash: true`, its note unchanged (no silent shift) | default (critic #8) |
| S8 | Tie at exactly .5 semitone | Round half up (towards higher MIDI), stated in code and tested | default (critic #2) |
| S9 | Storage | `suggested` lives only on `MeasuredString` (never stored): no Dexie migration, no `CALIBRATION_VERSION` bump, `CalibratedString` unchanged, worker unchanged (structured clone). Null on every row when plucks < 21 | default (critic #7) |

## Design

### Core — `core/instrument/notes/`

- `names.ts`: `noteName(writtenMidi)` = `spell()` pitch class in Ukrainian (S4) + case rule (S3).
- `suggest.ts` (moves `equalTemperedHz` here too, so A4 = 440 and the sign `sounding = written + T` live in one file):
  - `suggestNote(hz, transposition, offsetCents = 0)` → `{ writtenMidi, name, cents }`; written = round(sounding − offset) − T (S8).
  - `suggestNotes(hz: (number | null)[], transposition)` → `{ offsetCents, notes: ({ writtenMidi, name, cents, clash } | null)[] }`; offset per S2, clashes per S7.
- `index.ts` exports them; header updated.

### Core — `core/recognition/recording/calibration/calibrate.ts`

- After all Hz are measured: `suggestNotes(hz, instrument.transposition)` → `MeasuredString.suggested` (+ `writtenMidi`, the stored one, for the comparison). Pitch measurement unchanged.
- `recording/index.ts` and `calibrate.ts` headers updated.

### UI — `src/app/transcription/calibration-panel`

- Result table: the column per S6, after «Струна». Existing tokens only, no new colours.

## Steps

- [x] ✅ Chunk 1 — core: `notes/names.ts`, `notes/suggest.ts` (+ `equalTemperedHz` moved), `suggested` + `writtenMidi` in `MeasuredString`, headers. 11 new specs in `notes/notes.spec.ts` + 1 in `recording.spec.ts`; 561/561 green, electron tsc clean, renderer build OK (initial 634.97 kB); real-take offset −31.1 cents
- [x] ✅ Chunk 2 — UI: «Пропонована нота» column after «Струна» (`suggestionCell` in the panel) + spec; stories.md BV-32 updated
- [x] ✅ Review: 562/562 specs, build 634.97 kB, electron tsc clean
- [x] ✅ You: UI check — calibrate with `strings-1-21.wav`: every row's suggestion = its string, no «≠»
- [x] ✅ PR to main, Linear BV-13 Done

## Log

| Date | Event |
|---|---|
| 2026-12-18 | Naive vs offset rounding checked on the real take; plan v1; Q1–Q3 answered (S1–S3) |
| 2026-12-18 | Critic: 9 objections (1 blocker, 3 major, 5 minor), blocker re-checked with node. Plan v2: circular median, blind mode out, spelling + label to confirm (S4–S6), chunks 3 → 2 |
| 2026-12-18 | S4–S6 approved (recommended); chunk 1 started |
| 2026-12-18 | Chunk 1 done (core): 561 specs green, build OK, offset −31.1 on the real take |
| 2026-12-18 | Chunk 2 done (UI): column per S6 in the calibration panel, 1 new spec |
| 2026-12-18 | Chunk 2 done; review green (562 specs, 634.97 kB, electron tsc clean); waiting for UI check |
| 2026-12-18 | UI check passed; PR |
