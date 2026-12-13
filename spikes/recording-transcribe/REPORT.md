# Spike S3 — MR.1: recording of my playing → notes (F15)

Date: 2026-11-14 · Plan: [final-plan.md](../../.claude/new-feature-planning/bandura-visual-prd/final-plan.md) MR, gate: ≥ 80% of the notes in «Акорди» (Chords) — correct string and onset ±50 ms. How to run — [README.md](README.md).

**Environment.** Ryzen 5 7600, Windows 11, everything on CPU, single thread. Python 3.13 venv: numpy 2.5, scipy 1.18, librosa 1.0, onnxruntime 1.32, basic-pitch 0.4.0 (`--no-deps`, ONNX model only). Node 22 — for the JS benchmark.

## Input

MR.0 recordings (`inputs/recordings/`), made with the app: WAV PCM 24-bit, mono, **48 kHz**, no clipping (peak 0.68 / 0.78 / 0.96).

| File | Duration | Purpose |
|---|---|---|
| `strings-1-21.wav` | 72.5 s | calibration: 21 plucks, ≈ one every 3 s |
| `chords.wav` | 56.1 s | accuracy (gate) |
| `free-play.wav` | 77.5 s | qualitative: plausibility, extra notes |

## Calibration ([calibrate.py](calibrate.py) → `out/calibration.json`)

- The 21 strongest spectral-flux peaks (no closer than 1.5 s) = 21 plucks. Pitch rises from string to string — **order 1 → 21 confirmed**, no gaps. The remaining peaks are hand noise.
- Pitch: FFT 0.2–1.5 s after the pluck (no attack "pull"), search by harmonic sum ±150 cents from the preset, then parabolic refinement of the fundamental.

| String | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16 | 17 | 18 | 19 | 20 | 21 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| preset, Hz | 59.5 | 82 | 91 | 121 | 162 | 182 | 244 | 273 | 292 | 326 | 368 | 390 | 435 | 490.5 | 550 | 582 | 657 | 733 | 780 | 870 | 980 |
| measured, Hz | 59.1 | 80.2 | 90.3 | 120.3 | 161.3 | 180.7 | 241.1 | 271.9 | 291.0 | 324.3 | 365.5 | 391.0 | 432.2 | 485.6 | 549.8 | 583.6 | 650.3 | 732.6 | 787.4 | 856.5 | 958.8 |
| cents | −12 | **−39** | −12 | −10 | −7 | −12 | −21 | −7 | −6 | −9 | −12 | +4 | −11 | −17 | −1 | +5 | −18 | −1 | +16 | **−27** | **−38** |

- Median −11 cents: the bandura is slightly below the preset overall. Furthest off are strings 2, 21 and 20. All within ±50 cents, so the rule "audio → nearest string" (PRD §3) works with the preset too. But measured Hz are better for recognition.
- **The bass fundamental is weak:** on strings 1 and 2 it is 30–32 dB quieter than the strongest harmonic (on string 1 the strongest is the 4th, ≈ 236 Hz). This is the main reason Basic Pitch loses the basses.
- Above the 4th harmonic the strings are slightly "stiff": harmonics sit above the exact multiples (the 5th harmonic of string 1 is 300 Hz, not 295.5).

## Ground truth for «Акорди» ([ground_truth.py](ground_truth.py) → [truth/chords.truth.json](truth/chords.truth.json))

**What was played.** 13 chord clusters, picked by hand from the spectrogram (lowest string + sustained harmonics): A1, A1, A2, A2, A3, A3, A4 ×3, A1, A2, A3, A4. **65 notes** in total. One more spot, 51.5–52.6 s, is moved to `ignore`: strings 5 7 9 10 11 sound there — none of the 4 chords (the chord was apparently changed mid-way).

**"One string at a time" is really a fast arpeggio.** 25–130 ms between plucks, the whole cluster lasts 100–380 ms. "Together" is a chord broken into 2–3 groups. So the string order inside a cluster decides whether a note lands within ±50 ms. And that order is the hardest thing to establish independently.

**How it was built:**
- **Onsets.** Spectral-flux peaks (step 2.7 ms); peaks closer than 20 ms are one pluck. Onset accuracy ≈ 3–5 ms.
- **Which string on which peak** — by hand ([CURATED](ground_truth.py)) with three hints:
  - `ls` — amplitudes of the string's "own" harmonics (≥ 12 Hz away from harmonics of the other strings in the chord) between neighbouring peaks, by least squares at exact frequencies;
  - `nnls` — NNLS of the spectrum increment over the chord's 5 templates;
  - `asc` — from bass to treble strings (prystrunky), as in the exercise.
- **The hints contradict each other.** `nnls` put string 9 on the first peak of cluster 0. An FFT over 330 ms shows F4 appears only after 4.73 s, so `nnls` was wrong. Hence `ls` and a spectrogram zoom decided.
- **Agreement with the curated ground truth:** bass-to-treble — 53 of 65 notes, `nnls` — 54 of 65.

**Confidence:**
- strings in a cluster — high;
- onsets — high;
- order in fast clusters (strings sharing harmonics: D–d, a–a) — medium.

So 4 readings are shown ([score.py](score.py)):
- **strict** — the curated ground truth; this is the gate;
- **bass-treble** — same onsets, but bass-to-treble order;
- **nnls-order** — order by `nnls`;
- **cluster** — the string must start anywhere within its cluster (upper bound).

Scoring tests: [tests/test_score.py](tests/test_score.py), 9 of them, green. They check:
- the 50 ms tolerance, inclusive;
- one prediction = one note;
- matching is better than greedy;
- `ignore`;
- the sign of the error;
- the `cluster` reading.

## Methods

- **A. Basic Pitch** ([method_basic_pitch.py](method_basic_pitch.py)): the ICASSP 2022 model (`nmp.onnx`, 230 KB) on onnxruntime CPU. Output — MIDI notes in concert pitch. Each note → Hz → nearest string in cents (measured Hz). A note > 100 cents from its string is then dropped.
  - `default`: onset threshold 0.5, frame 0.3, minimum 128 ms;
  - `mid`: 0.3 / 0.2 / 58 ms — best balance from a grid of 6 variants.
- **B. String templates** ([method_templates.py](method_templates.py)):
  - a string's template is the mean spectrum 50–400 ms after its pluck in `strings-1-21.wav` (STFT 4096, 50 Hz–4 kHz) + a flat template for noise;
  - each frame (step 5.3 ms) is decomposed by NNLS → activity of each string. Previous notes still ringing are part of the mix and don't hide the new one;
  - a string's onset is a jump in activity (43 ms later vs the maximum 43–85 ms before). Filtering:
    - ≥ 8% of the strongest jump nearby;
    - ≥ 4% of the recording's loud level;
    - after ≥ 1.5 × before;
  - the onset is snapped to a flux peak ±40 ms; no peak — not a pluck.
- **C. Hybrid** ([method_hybrid.py](method_hybrid.py)): a B note is kept if A-`mid` has a note on the same string ±60 ms. Basses (1–5) are kept without this check.

## Result on `chords.wav` (65 notes)

| Method | **strict** (gate) | extra | bass-treble | cluster | \|error\| median / p90 | time per 1 min of audio | where it runs | license, size |
|---|---|---|---|---|---|---|---|---|
| A. Basic Pitch `default` | 33.8% | 43 | 32.3% | 47.7% | 13 / 25 ms (7 ms early) | 0.7 s | renderer (onnxruntime-web / tfjs) or native — not measured | Apache-2.0; model 230 KB + ONNX/TF engine |
| A. Basic Pitch `mid` | 72.3% | **166** | 72.3% | 86.2% | 14 / 27 ms | 0.7 s | same | same |
| **B. String templates** | **81.5%** | 56 | 66.2% | **92.3%** | 0 / 35 ms* | 1.0 s (Python); NNLS in JS — **0.27 s** | **renderer, pure TS**, no models | own code; data — 21 spectra (≈ 30 KB) |
| C. B ∩ A-`mid` | 73.8% | 31 | 61.5% | 80.0% | 0 / 38 ms* | 1.7 s | renderer + model A | as A + B |

\* B snaps the onset to the same flux peak as the ground truth. So the error here shows whether the right peak was chosen, not onset accuracy. Onset accuracy ≈ 3–5 ms.

**B vs varying settings** (the "loud level" threshold, everything else as above):

| Threshold | strict | extra | cluster |
|---|---|---|---|
| 0.02 | 84.6% | 116 | 93.8% |
| 0.03 | 83.1% | 81 | 93.8% |
| **0.04** | **81.5%** | **56** | 92.3% |
| 0.06 | 67.7% | 24 | 75.4% |

Is it overfitted to the file:
- B's settings were tuned on the same `chords.wav`.
- Split-half check: tuning on 0–28 s and on 28–56 s gives the same parameters, and the result on the second half is the same.
- On the 53 notes where the curated ground truth matches bass-to-treble order (i.e. without influence from `nnls`, which is related to B), B scores **81.1%**. So B's result is not a consequence of the ground truth partly relying on NNLS.

**Per string** (strict, found / in ground truth):

| Method | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| A `default` | 0/3 | 0/3 | 0/3 | 1/7 | 0/3 | 2/6 | 0/7 | 1/3 | 4/7 | 1/3 | 6/10 | 3/3 | 3/3 | 1/4 |
| B | 2/3 | 3/3 | 3/3 | 5/7 | 2/3 | 5/6 | 6/7 | 2/3 | 7/7 | 1/3 | 8/10 | 3/3 | 3/3 | 3/4 |

Basic Pitch barely sees the basses (1–5): the fundamental is weak, and the model was trained on other instruments.

## Other recordings

- **`strings-1-21.wav` (single plucks):**
  - B finds 21/21, but adds **41 extra notes**. These are "ghosts" at the pluck moment on strings whose frequency is a multiple: D → d / a, d → d″, a → a′.
  - A `default`: 19/21, 12 extra.
- **`free-play.wav`, ≈ 77 s.** No ground truth; ≈ 257 flux peaks, so probably around 200 plucks.
  - Notes: B — 336, A `default` — 185, A `mid` — 476.
  - Only 154 B notes are confirmed by A `mid` (same string ±50 ms).
  - In the plot `out/plots/free-play-*.png`: B puts ≈ 40 notes on string 1, which isn't audible in the fragment. The D2 template consists almost entirely of the harmonics of d / a / d′, so any combination of them "switches on" string 1.
  - The rest of B's notes fall on lines that really do start. A `mid` re-triggers on long sounds.

## What didn't work / caveats

- **Extra notes are the main weakness of both methods:**
  - B has ≈ 0.9 extra per correct note;
  - thresholds that cut the extras also cut correct notes (table above).
- **Tried and rejected** (all worse on «Акорди»):
  - two templates per string (attack + sustain): 78.5% / 125 extra;
  - pluck-noise templates: 76.9% / 49;
  - dropping the weak octave partner: 70.8%;
  - checking that the fundamental really rose: doesn't separate ghosts from notes.
- **Ground truth:**
  - string order in fast clusters is manual;
  - it can only be checked more precisely with a slower recording;
  - the `cluster` reading (92% for B) shows B finds the strings; the losses are mostly in the order inside a chord.
- **Templates come from a single calibration recording.** Not checked:
  - another microphone / another placement;
  - a change of tuning: after retuning, calibration must be repeated;
  - a different pluck strength.
- **The gate is passed narrowly:** 81.5% vs 80%, one file, 65 notes.

## Recommendation for D11 (status — proposed)

**Method B: string templates from the calibration recording + NNLS + per-string onsets, in the renderer, in TypeScript.**

Why:
- **Accuracy.** The only method that passes the gate (81.5% strict, 92% by cluster). Basic Pitch — 34% with default thresholds and 72% / 166 extra at its best.
- **No dependencies.** No models, engines or native process.
- **Speed.** NNLS kernel in JS vs scipy:

  | Frames | Time for 56 s of audio | Per 1 min | Difference |
  |---|---|---|---|
  | 10,527 × 22 templates | 248 ms | 0.27 s | 5·10⁻⁶ |

  STFT 4096 with hop 256 adds ≈ 11k FFTs per minute. Roughly < 1 s per minute of recording in total.
- **Knows this particular instrument.** Tuning, timbre and microphone come from calibration; a different bandura = a different calibration.

**What to do in MR.3** (`core/recognition`, `transcribeRecording(pcm, instrument) → Score`):
1. **Calibration as instrument data.** The "strings 1 → 21" recording → measured Hz and 21 spectra (on a Hz grid, so it works with any sample rate).
   - Checks: pitch rises, each string within ±100 cents of the preset.
   - Without calibration, recognition is unavailable (or a warning).
2. **Pipeline as in [method_templates.py](method_templates.py):**
   - STFT 4096 / 256 → NNLS (coordinate descent on the Gram matrix, with warm start);
   - activity jumps → snapping to flux peaks (step 128);
   - parameters as in B: rel 0.08, floor 0.04, ratio 1.5, lag 8, memory 16, ≥ 120 ms between onsets of the same string.
3. **Test on the MR.0 recordings.**
   - Port `score.py` (per-string matching, ±50 ms, `ignore`) + `truth/chords.truth.json` as a fixture: strict ≥ 80%.
   - On `strings-1-21` — 21/21; record the number of extras as a metric, not a requirement.
4. **Extra notes are left to the editor (M3a).** In MR.3 or later, worth trying:
   - sparse decomposition at the pluck moment (greedy choice of strings that explain the increment);
   - several plucks per string of different strength during calibration;
   - a separate threshold for string 1.

## Installation without system changes

- `.venv` created with `uv venv` in the spike folder: 471 MB, not in git.
- basic-pitch installed with `--no-deps`: no TensorFlow, only its ONNX model from the wheel.
- Nothing was installed globally.
- In git:
  - scripts;
  - `truth/chords.truth.json`;
  - `out/**/*.notes.json`;
  - `out/scores/`, `out/calibration.json` (≈ 370 KB).
- Plots, `.npy` and benchmark data are reproduced by `run_all.sh`.
