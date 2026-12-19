/**
 * core/tuner — microphone samples → the pitch of the string being tuned (BV-16, plan:
 * .claude/new-feature-planning/tuner/plan.md, T5 / T5b). Framework-free, no Web Audio: the page feeds it the capture
 * worklet's chunks (T6) and the specs feed it WAV takes and synthetic tones.
 *
 * `createTuner(sampleRate, targets, mode)` → Tuner: push chunks of any size, read `reading()` / `level()` after each.
 *   reading   {order, hz, cents, targetHz, held} or null (nothing yet; after setTargets / setMode / reset until the next
 *             one). cents = 1200·log2(hz / targetHz), smoothed (EMA τ 100 ms, first reading raw). held = the string has
 *             faded (no estimate for 0.25 s): the last reading, kept until the next pluck (T11).
 *   level     RMS of the last 0.1 s in dBFS (full-scale sine ≈ −3), floor −100: the «Чую… / Тихо» hint (T13). The
 *             estimator's RMS gate is −60 dBFS (PITCH_SETTINGS.minRms).
 *   «Авто»    the nearest target to the sounding string, locked until the next pluck; «Вручну» = one string, ±600 c.
 *   Semitone neighbours (8/9, 11/12, 15/16, 18/19 of «Моя бандура», ≈ 100 c apart): «Авто» names the NEAREST target, so
 *             a string more than 50 c off reads as its neighbour (s11 +60 c → s12 −40 c, T4 / critic #17). Pick the
 *             string by hand («Вручну») to tune one that far off.
 *
 *   track/tracker.ts   `Tracker`: fixed hops (1024 at 48 kHz, = one capture chunk), per hop onset → which string →
 *                      how far → shown (its header has the rules and TRACK constants); `hopSize`.
 *   track/ring.ts      the last 0.5 s + the longest frame, contiguous (frames and the refine history are subarrays)
 *   track/onset.ts     `OnsetDetector`: live spectral flux in 1/6-octave bands (a new pluck, also under a ringing string)
 *   track/new-string.ts `NewString`: which string's partials rose since the onset (a pluck over a ringing string, T10)
 *
 *   pitch/search.ts    where to look and over how many samples. `searchRange(targets)` = lowest target − 600 c …
 *                      highest + 600 c (the full-range search that decides the lock); `{priorHz, cents: 600}` = around
 *                      the locked / manual string, which keeps the octaves out (critic #3). `windowSize(rate, minHz?)`
 *                      = W: 2048 at 48 kHz scaled by the rate (1882 at 44.1 kHz), grown only when the frame would hold
 *                      < 1.75 periods of `minHz` («Моя бандура»: 43 Hz → 1943, so it stays 2048).
 *   pitch/estimate.ts  `estimatePitch(frame, rate, search)` → {hz, clarity, rms} | null: MPM — NSDF from the
 *                      autocorrelation + energy terms, key maxima, parabolic lag; RMS and clarity gates. Full range picks
 *                      the shortest lag ≥ 0.95 × the best (MPM), around a prior the best one.
 *   pitch/refine.ts    `refinePitch(history, rate, hz)`: the fundamental's own FFT peak near `hz` over the last ≤ 0.5 s —
 *                      the refine step of `measurePitch` (calibration), so tuner and calibration agree (T5b).
 *   pitch/near.ts      `pitchNear(history, rate, W, priorHz)`: estimate on the last W, then refine — the locked reading.
 *
 * Why two steps in pitch/: the NSDF period is a mix of all partials, so on a stiff string (upper partials sharp) it
 * reads up to +16 c above the fundamental that `measurePitch` measures (strings-1-21.wav s15, s17; critic #7). The FFT
 * peak needs a long window to resolve a weak low fundamental, so it only runs once the NSDF has said which string it is.
 *
 * The autocorrelation is `autocorrelate` from core/recognition/recording/signal/fft.ts, imported from that FILE, not
 * through core/recognition/recording's index: the tuner needs the FFT, not transcription's public surface (T20).
 */
import { estimatePitch, KEY_MAX, MIN_CLARITY, MIN_RMS, PRIOR_KEY_MAX, type PitchEstimate } from './pitch/estimate';
import { pitchNear, type NearPitch } from './pitch/near';
import { refinePitch, REFINE_CENTS, REFINE_MAX_SECONDS } from './pitch/refine';
import { searchBounds, searchRange, SEARCH_MARGIN_CENTS, windowSize, type PitchSearch } from './pitch/search';
import { NEW_STRING } from './track/new-string';
import { ONSET } from './track/onset';
import { hopSize, Tracker, TRACK, type TunerMode, type TunerReading } from './track/tracker';
import type { TunerTarget } from '../instrument';

export { estimatePitch, hopSize, pitchNear, refinePitch, searchBounds, searchRange, windowSize };
export type { NearPitch, PitchEstimate, PitchSearch, TunerMode, TunerReading };

export interface Tuner {
  /** Microphone samples, any chunk size; processed in fixed hops (`hopSize`), so chunking never changes a reading. */
  push(samples: Float32Array): void;
  /** The current reading; null before the first one and after setTargets / setMode / reset until the next one. */
  reading(): TunerReading | null;
  /** RMS of the last 0.1 s, dBFS (full-scale sine ≈ −3), floored at −100. */
  level(): number;
  /** Another bandura (the viewed tab changed, T18): mode and manual string kept; lock, reading, smoothing restart. */
  setTargets(targets: readonly TunerTarget[]): void;
  /** «Авто» / «Вручну» string: lock, reading, smoothing restart. */
  setMode(mode: TunerMode): void;
  /** Forget everything heard («Зупинити» / restart): no reading until the next pluck. */
  reset(): void;
}

/** A tuner for one stream at `sampleRate`, aiming at `targets` (core/instrument `tunerTargets`). */
export function createTuner(sampleRate: number, targets: readonly TunerTarget[], mode: TunerMode): Tuner {
  const t = new Tracker(sampleRate, targets, mode);
  return {
    push: (samples) => t.push(samples),
    reading: () => t.reading(),
    level: () => t.level(),
    setTargets: (next) => t.setTargets(next),
    setMode: (m) => t.setMode(m),
    reset: () => t.reset(),
  };
}

/** The tracker's tuned constants (chunk 3 log in the plan). */
export const TRACK_SETTINGS = { ...TRACK, onset: ONSET, newString: NEW_STRING } as const;

/** The estimator's tuned constants (chunk 2 log in the plan). */
export const PITCH_SETTINGS = {
  keyMax: KEY_MAX,
  priorKeyMax: PRIOR_KEY_MAX,
  minRms: MIN_RMS,
  minClarity: MIN_CLARITY,
  searchMarginCents: SEARCH_MARGIN_CENTS,
  refineCents: REFINE_CENTS,
  refineMaxSeconds: REFINE_MAX_SECONDS,
} as const;
