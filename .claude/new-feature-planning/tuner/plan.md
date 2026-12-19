# BV-16 (story BV-35) — Tuner

Status: **code done, UI check next** · 2026-12-19 · branch `feat/bv-16-tuner` (from `main` after PR #15) · Linear BV-16 · objections: [critic-objections.md](critic-objections.md) · wireframe: [instruments.html](../page-wireframes/wireframes/instruments.html) «Тюнер» card (D38, W7)

## Goal (story)

On «Інструменти»: microphone → current pitch live, deviation in cents from the string's note in the bandura's tuning (transposition, D37).
Done when: string chosen manually or automatically (nearest); response ≤ 100 ms, stable reading on a decaying string; tests on the recordings; your check with a bandura.

## What exists (verified in code)

- **Targets.** `StringSpec.referenceHz` (`core/instrument/model.ts`) — "the reference for calibration and the tuner". `StringDef.hz` = calibration Hz, else `referenceHz`.
  - «Моя бандура» (`presets/my-bandura.ts`): the PRD's measured table vs ET at T = −3: s1 −63.9, s4 −35.0 … s17 −5.9 (spread 58 c; octave strings 1/4 differ by 29 c).
  - Wizard banduras: ET + T + offset (`notes/reference.ts` `referenceHz`), offset = circular median (`notes/suggest.ts`, S2).
- **Helpers.** `equalTemperedHz`, `noteName`; page `wording.ts`: `midiLabel`, `hzLabel` (comma), `centsLabel`, `deviationCents`. `mapFrequency` does not fit (calibration Hz, ±50 c).
- **Offline pitch** (`recognition/recording/calibration/measure-pitch.ts`): Hann + FFT zero-padded to 2^20 + harmonic sum ±`searchCents` + parabola; reads the fundamental's own bin. Not live; it is the spec truth.
- **FFT** (`recognition/recording/signal/fft.ts`): `realSpectrum` = magnitudes only. `signal/onset-strength.ts` = spectral flux.
- **Microphone** (`core/recording`): `startRecording` = raw `getUserMedia` (EC/NS/AGC off), `AudioContext` at the device rate, capture worklet posting 1024-frame chunks; keeps the take; no streaming API. **No spec covers `startRecording`** (`recording.spec.ts` = WAV, signal helpers, worklet). Texts: `app/recording/names.ts` `startErrorText`.
- **Page** (`pages/instruments`): one column ≤ 760 px; the wizard dialog opens here (`WizardLauncher.start()`); `BanduraWizard` = mic pattern (X6: provided in the component, `player.pause()`, device list re-read after permission, `onLost`, `generation` guard against a late start).
- **Wireframe card:** «Мікрофон» select + «Слухати»; «Авто | Вручну» «найближча струна»; «струна 11» / big «ля» / «звучить фа♯4»; SVG gauge ±50 c, ticks every 10, shaded ±3 c, ink needle; «−4.7 цент», «369.0 Гц · ціль фа♯4 = 370.0 Гц»; 21-button grid «Струна (вручну)» (11 pressed in «Авто»). Ink only (W7). `.cols` = `minmax(0, 1fr) 560px`.
- **Electron:** mic permission + `blob:` worklets already allowed. No change.
- **Recordings** in `RECORDINGS_DIR` = `.claude/new-feature-planning/bandura-visual-prd/inputs/recordings` (`fixtures/load.ts`), 48 kHz: `strings-1-21.wav` (truth: `spikes/recording-transcribe/out/calibration.json` — onset, Hz, `partials_db` per string); `chords.wav` (truth `spikes/recording-transcribe/truth/chords.truth.json`: `notes` {string, onset, cluster, chord}); `free-play.wav` (no truth).

## Decisions

| # | Question | Answer | Status |
|---|---|---|---|
| T1 | Appearance | Wireframe «Тюнер» card; ink only, no new tokens (W7) | ✅ D38 |
| T2 | Target Hz | ET(writtenMidi, T) + the bandura's offset = circular median of its `referenceHz` vs ET (S2 helper); same for every bandura. «Моя бандура» ≈ −16.4 c | ✅ user Q1 (revisited, critic #8) |
| T2b | Stored references | One library upgrade (Dexie v6): every bandura's `referenceHz` := T2 target (wizard banduras unchanged except rows kept from a stored def), rev + 1; `MY_BANDURA` preset gets the same values. Strings table and tuner then agree. Calibrations re-checked by `calibrationFits` (±50 c; «Моя бандура» s1 moves +47.5 c → still fits, logged) | ✅ user B |
| T3 | Bandura | Viewed tab's | ✅ user Q3 |
| T4 | String choice | Opens in «Авто». Lock = nearest target after 2–3 agreeing full-range hops; kept until the next pluck. Click a number → «Вручну». Semitone neighbours (8/9, 11/12, 15/16, 18/19): a string > 50 c off reads as its neighbour — documented | ✅ user Q2 + critic #3, #17 |
| T5 | Estimator | New `core/tuner`, MPM (NSDF + parabolic lag). Full-range search only to decide the lock; once locked or in «Вручну»: ±600 c around the target. Lag range from the targets (lowest − 600 c … highest + 600 c). W = 2048 @ 48 kHz, scaled by rate. Chunk 2: full range k = 0.95; around a prior the highest key maximum (k = 1); gates clarity ≥ 0.85, RMS ≥ −60 dBFS; W 2048 @ 48 kHz (1882 @ 44.1) | ✅ chunk 2 (data) (critic #3, #5) |
| T5b | Agreement with calibration | Log tuner vs `measurePitch` per string over 0.2–1.5 s; gate mean ±2 c. Fallback if it fails: after the lock, refine Hz by a zero-padded FFT peak of the locked fundamental (the `measurePitch` refine) over a growing window ≤ 0.5 s | ✅ chunk 2: NSDF alone fails (10/21 outside ±2 c, s17 +16.5); fallback `refinePitch` passes 21/21 vs `measurePitch` on the same samples |
| T6 | Where it runs | Main thread on the capture worklet's chunks; no worker, no AnalyserNode | proposed |
| T7 | Mic API | core/recording `startListening({deviceId, onSamples, onLost})` → `{info, level(), stop()}`; `openCapture` shared with `startRecording` only after `startRecording` specs exist (green on the old code) | proposed (critic #9) |
| T8 | Response ≤ 100 ms | Algorithmic: onset (truth) → first reading on the right string, max ≤ 100 ms over the 21 plucks of `strings-1-21.wav`; median and the cents of that first reading logged, not gated. Gated at 44.1/48 kHz only; other rates logged. Perceived latency = your check | ✅ user C + critic #1, #20 |
| T9 | Stable on decay | Shown as it is, smoothed (first reading raw, then EMA τ ≈ 100 ms; reset on a new pluck). Gate = no jitter: hop-to-hop |Δ| ≤ 1 c after smoothing, no reversal > X c within Y ms (X, Y measured and logged), no gap until the gate closes; raw estimator (lock off, ±600 c around the true string) never leaves that string | ✅ user A + critic #2; chunk 3 measured gates (≤ 1 c per hop fails on real glide/drift, raw estimate moves the same): attack ≤ 5 c per hop, after ≤ 4 c; reversals ≤ 2 c within ±107 ms; raw ±600 c 2046/2046 hops on its string — proposed |
| T10 | Re-lock | New pluck = spectral-flux onset (`onset-strength`) or the free-range candidate differing from the lock for N hops with clarity ≥ gate. Spec: s9 then s11 0.5 s later mixed → lock moves ≤ 100 ms after the second onset | proposed (critic #4) |
| T11 | After the string fades | Last steady reading stays dimmed (opacity) until the next pluck or «Зупинити». Owned by core (`held`), the listener only exposes it | ✅ user Q4 + critic #13 |
| T12 | Calibration Hz | Not shown. One static dim line under the card: «Після підстроювання перекалібруйте бандуру» | ✅ user Q5 + D |
| T13 | Level hint | While listening with no reading: «Чую…» / «Тихо» from `level()` (ink) | ✅ user D |
| T14 | Gauge and numbers | ±50 c arc; beyond: needle pinned, number real. In tune = shaded ±3 c, cents text bold. Comma decimals: «−4,7 цент», «369,0 Гц · ціль фа♯4 = 368,0 Гц». Big = string `name`; «звучить» = `midiLabel(writtenMidi + T)`. States: before the first pluck / no reading → «—», needle hidden; «Вручну» with nothing within ±600 c → «—». Grid marks the locked string in «Авто» too (as the wireframe) | proposed (critic #16) |
| T15 | Mic lifecycle (X6) | Service provided in the tuner component; nothing starts before «Слухати»; «Слухати» pauses playback; route change / destroy / wizard opening stop it and it stays stopped after the wizard closes; `generation` guard against a late start; device lost → stop + «Мікрофон відключено.»; start errors via `startErrorText`, shown in the card; «Зупинити» while listening; `reading` signal set per chunk (no rAF throttle) | proposed (critic #10, #12) |
| T16 | Device select | Card's own «Мікрофон» select, kept while the page is open; change while listening restarts | ✅ user Q7 |
| T17 | Placement | Wireframe's right column 560 px; above «Струни» below ≈ 1400 px | ✅ user Q6 |
| T18 | Viewed tab changes while listening | Targets switch at once; mode + manual number kept; smoothing reset | proposed |
| T19 | chords.wav | No crash / no NaN; «Авто» names a chord string — logged only, not gated (polyphony is out of scope) | proposed (critic #6) |
| T20 | `autocorrelate` | Exported from `signal/fft.ts` and imported from that file (not via `core/recognition/recording/index.ts`); signed (second FFT of |X|² or inverse); specced vs a time-domain sum | proposed (critic #14) |
| T21 | Who keeps references normalized | Callers: the wizard (W3/W10) is the only writer of new defs; `saveBandura` does not normalize | proposed (chunk 1 question) |
| T22 | Refine history start | Chunk 3: refine from the onset with weight 0 at 30 ms → 1 at 180 ms (a hard switch at 150 ms jumped 10–18 c on stiff strings) | ✅ chunk 3 (data) |
| T23 | Cost (chunk 2: `pitchNear` 3.5 ms per 21 ms chunk ≈ 16 % of a core) | Every chunk; chunk 3 logs it on `free-play.wav`; every second chunk only if the UI check shows load | ✅ chunk 3: 1.9 ms per 1024-hop ≈ 9 % of a core |
| T24 | Smoothing on a same-string re-pluck | Continuous (re-pluck = onset + ≥ 12 dB level rise restarts the refine, not the EMA); EMA restarts on lock change, hold, `setTargets`/`setMode`, `reset` | proposed (chunk 3) |
| T25 | Pluck over a ringing string | "Partials that rose since the onset" picks the candidate; the new lock reads its own FFT peak ±100 c; flux without a level rise only starts a search («Авто») | ✅ chunk 3 (T10 needed it) |
| T26 | Clicking a string number (chunk 5 question) | Any number, the auto-locked one included → «Вручну» on that string (T4); «Слухати» needs no suspended state (the wizard dialog is modal) | proposed |
| T27 | Card details beyond the wireframe (chunk 6) | No reading → big «—», «струна N» blank; «Чую… / Тихо» replaces «звучить…» while listening with no reading; «найближча струна» only in «Авто»; unlabeled devices «Мікрофон N»; «Вручну» starts on the locked string, else the last manual one, else 1; «Вручну» with no reading shows «—», not the chosen string | proposed — your UI check |

## Design

**core/instrument** — `tunerTargets(def)` → per string `{order, name, writtenMidi, soundingMidi, targetHz}` (T2); `etOffsetCents(def)` = circular median (reuse S2). `MY_BANDURA` references updated (T2b).

**core/library** — `dexie.version(6)` upgrade (T2b): instruments' `referenceHz` := T2 targets, rev + 1.

**core/tuner** (new, framework-free, `index.ts` header):

```ts
type TunerMode = { kind: 'auto' } | { kind: 'manual'; order: number }
interface TunerReading { order; hz; cents; targetHz; held: boolean }
interface Tuner { push(samples: Float32Array): void; reading(): TunerReading | null; level(): number; setTargets(t: TunerTarget[]): void; setMode(m: TunerMode): void; reset(): void }
function createTuner(sampleRate: number, targets: TunerTarget[], mode: TunerMode): Tuner
```

Internals: `pitch/` (NSDF, peak pick full range or ±600 c), `track/` (ring buffer, hop, onset, lock/re-lock, EMA, hold).

**core/recording** — `startListening` (T7).

**app** `pages/instruments/tuner/` — `tuner-io.ts` (`TUNER_IO` `{listInputs, startListening}`), `tuner-listener.ts` (`@Injectable()` in the component: `phase`, `error`, `devices`, `deviceId`, `mode`, `reading`, `level`; `setBandura`, `setMode`, `setDevice`, `start`/`stop`), `tuner.ts/.html/.scss/.spec.ts` (`app-tuner`, inputs `bandura`, `suspended`). Page: `.cols` grid.

## Steps

- [x] ✅ Plan v1, Q1–Q7, critic (2 blockers, 8 major, 10 minor), A–D, Q1 revisited → plan v2
- [x] ✅ Chunk 1 — targets: `etOffsetCents` (shared `circularMedianCents`), `tunerTargets`, `normalizeReferences` (`notes/targets.ts`), `MY_BANDURA` = normalized `MY_BANDURA_MEASURED` (−16.4 c), Dexie v6 upgrade (moved rows rev + 1, calibrations untouched, all fit; s1 +47.5 c max); 639/639 specs, build, electron tsc green (code-writer, Opus)
- [x] ✅ Chunk 2 — estimator: `autocorrelate` (signed, FFT twice), `core/tuner/pitch` (`estimatePitch`, `refinePitch`, `pitchNear`, `searchRange`, `windowSize`); synthetic refined ≤ 0.03 c, full range 6/126 octave errors (all s2, logged); take: prior 0 octave errors, full range at +73 ms 21/21; 649/649 specs (twice), build, electron tsc green (code-writer, Opus)
- [x] ✅ Chunk 3 — tracker: `core/tuner/track` (ring, onset, new-string, tracker) + `createTuner`; hop 1024 @ 48 kHz, lock after 2 hops, drift re-lock N = 4, EMA 100 ms, hold after 0.25 s; T8 max 75 ms (median 48) @ 48 kHz, 80 ms @ 44.1; T10 75 ms (0 and −6 dB); T17 s12 −40.4 c; chords 19/38 not held (32/38 incl. held, logged); 699/699 specs twice, build, electron tsc green (code-writer, Opus)
- [x] ✅ Chunk 4 — mic: 17 `startRecording` specs green on the old code first, then `openCapture` + `startListening` (`level()` = RMS of the last chunk, linear; `stop()` sync, idempotent, no flush) + 12 specs; fakes in `core/fixtures/fake-capture.ts` (build excludes `fixtures/`); recording + instrument specs 61/61, build, electron tsc green (code-writer, Sonnet; run in parallel with chunk 3)
- [x] ✅ Chunk 5 — `TUNER_IO` + `TunerListener` (signals phase, error, devices, deviceId, mode, targets, reading, level, hearing ≥ −60 dBFS; setBandura, setMode, setDevice, start, stop, suspend; generation guard; device list re-read after every start) + shared fake `testing/tuner-io.ts`; 722/722 specs, build, electron tsc green (angular-specialist, Opus)
- [x] ✅ Chunk 6 — `app-tuner` card per the wireframe (gauge, «Авто | Вручну», 21-button grid, level hint, recalibration line, error line) + page `.cols` grid (tuner first ≤ 1400 px), `centsDecimalLabel`; 737/737 specs, build 640.96 kB (no `@defer` needed), electron tsc green (angular-specialist, Sonnet)
- [x] ✅ Chunk 7 — docs: headers checked (all current), CLAUDE.md (schema 6, core/tuner, startListening), stories.md BV-35 🔄, banduras N2; 737/737 specs, build 640.96 kB, electron tsc green (doc-writer, Sonnet)
- [ ] You: UI check with a bandura (response, decay, auto/manual, device, «Моя бандура» table after the upgrade) ← next
- [x] ✅ PR #16 to main (2026-12-19, opened before the UI check at your request)
- [x] ✅ Linear BV-16 Done (2026-12-19, at your request; PR #16 merged; the bandura check box stays open)

## Log

| Date | Event |
|---|---|
| 2026-12-19 | Plan v1 from code reading: `measurePitch` offline-only → live estimator (T5); no streaming mic API → `startListening` (T7); Q1–Q7 open |
| 2026-12-19 | Q1–Q7: all recommended. Critic: T8/T9 unmeetable as written (attack glide +18…45 c, decay drift 20–30 c), full-range auto → octave errors, W = 2048, Q1 → C proposed |
| 2026-12-19 | Q1 revisited → ET + offset with a library upgrade (T2, T2b); A: show the glide smoothed; C: ≤ 100 ms algorithmic; D: level hint + recalibration line. Plan v2: 7 chunks |
| 2026-12-19 | Chunk 1 done. Offset of «Моя бандура» −16.4 c; moves s1 +47.5 … s17 −10.5 c; v6 upgrade normalizes every row incl. soft-deleted, only moved rows get rev + 1; `referenceHz` moved to `notes/targets.ts` (import cycle); 5 spec files switched from literal Hz to `MY_BANDURA` references |
| 2026-12-19 | Chunk 2 done. NSDF pulled sharp by strong partials → declared fallback refine is the reading path; refined vs one `measurePitch` over all 0.2–1.5 s: s1 +9.2 c (attack in the history) → T22. Cost → T23 |
| 2026-12-19 | Chunk 4 done before chunk 3 (no shared files). Seen under full-suite load: `instrument-session.spec` «setActive switches the bandura…» failed once, passes alone — watch for flakiness |
| 2026-12-19 | Chunk 3 done (resumed after a usage limit). T9 ≤ 1 c per hop held on 2141/2282 hops; the rest = real glide (attack ≤ 4.5 c/hop, s1 drift −22 → −65 c over 1.3 s) → measured gates (T9); T22 ramp instead of a switch; T24, T25 added |
| 2026-12-19 | Chunk 5 done. `start()` before `setBandura` is a no-op; `stop()` keeps `error` until the next start; `targets` signal added for the card |
| 2026-12-19 | Chunk 6 done; choices beyond the wireframe → T27 |
| 2026-12-19 | Chunk 7 done; code complete, waiting for your UI check (T9 gates, T24, T26, T27 proposed — confirm there) |
| 2026-12-19 | PR #16 opened (8 commits); UI check still open |
| 2026-12-19 | PR #16 merged; Linear BV-16 Done; UI check with a bandura still open |
