# BV-16 / BV-35 tuner — critic objections to plan v1

2026-12-19 · on [plan.md](plan.md). "Checked with node" = a throwaway plain-MPM script (time-domain NSDF, key maximum k = 0.9, parabolic lag) on `strings-1-21.wav`; truth = `spikes/recording-transcribe/out/calibration.json` (onset + `measurePitch` Hz per string). Script not in the repo.

Count: **2 blockers, 8 major, 10 minor**.

## Objections

1. **Blocker — T8 unmeetable: the string is sharp at the attack.** Checked, W = 2048: readings whose window ends at +53 / +73 ms are sharp on every string (median +26 / +18 c, max +44 / +45). +300 ms: median still +10 c; from ≈ +0.8 s ≈ +1.5 c. Physical glide, not estimator error. "Settled pitch" undefined (circular if the tuner's own reading).
   **Fix:** T8 = onset → first reading **on the right string**, max ≤ 100 ms over 21 plucks, median logged; cents of that reading logged, not gated. Truth = `out/calibration.json`.
2. **Blocker — T9 unmeetable: the pitch moves 20–30 c over the decay.** +0.3 s ≈ +10 c; +0.8 s +1…+8 (s17 +17); +1.5 s −3…−9; +2.5 s s5 −27, s8 −29 with clarity ≥ 0.89. "No string switch" is guaranteed by the lock → circular.
   **Fix:** stable = no jitter: after smoothing hop-to-hop |Δ| ≤ 1 c, no reversal > X c within Y ms (X, Y measured and logged), no gap until the gate closes; the raw estimator (lock off, ±600 c around the true string) never leaves that string. Needs question A.
3. **Major — full-range «Авто» → octave errors = a confidently wrong string.** NSDF at 2τ is high for any periodic signal, so the 2τ check cannot reject a sub-octave. Checked full range: s2 +1200 at +43/+53 ms; +0.8 s s2, s4 +1200, s20 −1195; +0.3 s s19 −1874. Weak fundamentals (s1 −32 dB under partial 4, s2 −30, s3 −18, s4 −14). Octave strings D = 1, 4, 7, 14, 21; G = 2, 5, 10, 17; A = 3, 6, 11, 18. Fixed 44 Hz–1.4 kHz fits only «Моя бандура» (notes 24…96, T ±12 allowed).
   **Fix:** full range only to decide the lock, after 2–3 agreeing hops (checked: 0/21 wrong at +73 ms); once locked, ±600 c around the locked target (as «Вручну"; 0/21 octave errors at +0.8/+1.5/+2.5 s). Lag range from the targets (lowest − 600 c … highest + 600 c).
4. **Major — re-lock misses a new string plucked while the previous one rings** (no 12 dB rise; `strings-1-21` plucks are 3 s apart so its spec can't catch it).
   **Fix:** onset from spectral flux (`signal/onset-strength.ts`) or a lower rise; also re-lock when the free-range candidate differs from the lock for N hops with clarity ≥ gate. Spec: s9 then s11 0.5 s later mixed → lock moves within ≤ 100 ms of the second onset.
5. **Major — 4096 cannot meet 100 ms** (fully after onset only at +85 ms, + up to 21 ms chunk wait). W = 2048: right string 21/21 at +73 ms; max lag ≈ 1141 (42 Hz) still overlaps 907 samples.
   **Fix:** W = 2048 @ 48 kHz scaled by rate; grow only when the lowest target needs it, log response then.
6. **Major — chords.wav «Вручну» ±5 c gate does not test the tuner** (5 strings ring; s9's ±600 window holds A4 of the same chord; glide; calibration Hz from another take).
   **Fix:** chords.wav: no crash / no NaN; «Авто» names a chord string — logged only.
7. **Major — tuner vs calibration must agree; no fallback.** `measurePitch` reads the fundamental's own bin (`measure-pitch.ts:8-10, 52-62`); NSDF period is dominated by strong partials, pulled sharp on stiff strings (+0.8 s: s17 +17, s1 +8, s15 +8 vs `measurePitch`, partly glide).
   **Fix:** log the 0.2–1.5 s comparison per string first; declared fallback: once locked, refine Hz with a zero-padded FFT peak of the locked fundamental (the `measurePitch` refine) over a growing window ≤ 0.5 s.
8. **Major — change Q1's recommendation.** «Моя бандура» `referenceHz` vs ET at T = −3: s1 −63.9, s4 −35.0, s5 −29.8, s3/s6 −28.3 … s17 −5.9 (spread 58 c); octave strings 1 and 4 differ by 29 c. A freezes an out-of-tune table. Story: "the string's note in the bandura's tuning" → B or C. Wizard banduras are ET + T + offset already (`notes/reference.ts:13`) except rows kept from a stored def (`bandura-wizard/index.ts:118`).
   **Fix:** recommend C, offset = median deviation of `referenceHz` from ET (−16.4 c for «Моя бандура») in `tunerStrings`. Side effect: strings table «Відхилення» and tuner disagree for «Моя бандура» → question B.
9. **Major — `startRecording` has no spec** (`recording.spec.ts:12-119` = WAV, signal helpers, worklet), so "existing specs unchanged" protects nothing when extracting `openCapture`.
   **Fix:** chunk 2 first adds `startRecording` specs with fake `getUserMedia` / `AudioContext` / `AudioWorkletNode` (error kinds, rate from `getSettings()`, chunks → take, `onLost` and none after stop, 1 s flush timeout), green on old code, then extract. Or leave `startRecording` alone, `startListening` ≈ 40 separate lines.
10. **Major — no start race guard in T13.** Leaving, wizard opening or «Зупинити» during `starting` leaves a live mic.
    **Fix:** `generation` guard as in `BanduraWizard.record()`; specs: destroy / suspended / device change during starting.
11. **Minor — synthetic ±0.5 c optimistic** (980 Hz: lag ≈ 49, 1 sample ≈ 35 c, parabolic bias ≈ 1 c); pure tones ignore weak fundamentals and stiff partials. **Fix:** ±1 c; tones from `calibration.json` `partials_db`, upper partials +0…15 c.
12. **Minor — rAF throttle on `reading` redundant** (zoneless CD coalesces; `FrameClock` is for DOM writes). **Fix:** set the signal per chunk.
13. **Minor — hold (T10) has two owners** (core `held` vs chunk 3 "hold per Q4"). **Fix:** core owns it, tested on the WAV; listener exposes it.
14. **Minor — `autocorrelate` location and nature.** Exporting via `core/recognition/recording/index.ts` couples core/tuner to transcription's surface; `realSpectrum` is magnitude-only, a signed autocorrelation needs a second FFT of |X|² or an inverse. **Fix:** export from `signal/fft.ts`, import that file directly, spec vs a time-domain sum; after the lock a direct narrow-lag NSDF is cheap too.
15. **Minor — `level()` in `startListening` unused** (no meter in the wireframe). **Fix:** drop it, or a "signal present" hint → question D.
16. **Minor — UI states unspecified:** before the first pluck, no signal, «Вручну» with nothing within ±600 c; whether the grid marks the auto-locked string (wireframe: 11 pressed in «Авто»); tuner stays stopped after the wizard closes; where the error line goes. **Fix:** add to T12/T13.
17. **Minor — semitone neighbours in «Авто»** (8/9, 11/12, 15/16, 18/19 ≈ 100 c apart): > 50 c off reads as the neighbour. **Fix:** state in T4 + docs; spec s11 +60 c → s12 ≈ −40.
18. **Minor — paths/truth.** Recordings in `RECORDINGS_DIR` = `.claude/new-feature-planning/bandura-visual-prd/inputs/recordings` (`fixtures/load.ts:31`); use `out/calibration.json` as strings-1-21 truth (not `calibrateStrings` in the spec); `chords.truth.json` = `notes` {string, onset, cluster, chord}, `ignore`, `clusters`.
19. **Minor — chunk 1 too big.** **Fix:** 1a estimator (`autocorrelate`, `pitch/`, synthetic specs, raw WAV accuracy, #7 comparison); 1b tracker (onset, lock/re-lock, EMA, hold; T8/T9). Q1 before 1a; Q2, Q4 before 1b.
20. **Minor — sample-rate assumptions unstated** (1024-frame chunks at any rate; 16 kHz BT headset → 64 ms chunks). **Fix:** T8 gated at 44.1/48 kHz only; logged elsewhere.

## Questions for the user

- **A — "stable":** show the attack glide (≈ +20 c settling in 0.5–0.8 s) smoothed, or dim/hide until settled (≈ 300 ms)? Rec.: show, smoothed; T9 = no jitter.
- **B — if Q1 = C:** move «Моя бандура»'s stored `referenceHz` to ET − 16.4 c (library upgrade) so table and tuner agree, or accept the disagreement for this one bandura?
- **C — ≤ 100 ms perceived or algorithmic?** Device + display add ≈ 30–45 ms; perceived → algorithm budget ≈ 60–70 ms (borderline, right string at +73 ms).
- **D — level hint** («чую / тихо») while listening with no reading?

Recommended-answer changes: Q1 A → C (#8); Q5 A → one static dim line «Після підстроювання перекалібруйте бандуру»; Q2 keep A + re-lock rule (#4); Q3, Q4, Q6, Q7 unchanged.
