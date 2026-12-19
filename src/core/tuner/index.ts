/**
 * core/tuner — microphone samples → the pitch of the string being tuned (BV-16, plan:
 * .claude/new-feature-planning/tuner/plan.md, T5 / T5b). Framework-free, no Web Audio: the page feeds it the capture
 * worklet's chunks (T6) and the specs feed it WAV takes and synthetic tones.
 *
 * Chunk 2 = the estimator, `pitch/`. Chunk 3 adds `track/` (ring buffer, onset, lock, smoothing, hold) and
 * `createTuner` on top of it.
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
 * Why two steps: the NSDF period is a mix of all partials, so on a stiff string (upper partials sharp) it reads up to
 * +16 c above the fundamental that `measurePitch` measures (strings-1-21.wav s15, s17; critic #7). The FFT peak needs
 * a long window to resolve a weak low fundamental, so it only runs once the NSDF has said which string it is.
 *
 * The autocorrelation is `autocorrelate` from core/recognition/recording/signal/fft.ts, imported from that FILE, not
 * through core/recognition/recording's index: the tuner needs the FFT, not transcription's public surface (T20).
 */
import { estimatePitch, KEY_MAX, MIN_CLARITY, MIN_RMS, PRIOR_KEY_MAX, type PitchEstimate } from './pitch/estimate';
import { pitchNear, type NearPitch } from './pitch/near';
import { refinePitch, REFINE_CENTS, REFINE_MAX_SECONDS } from './pitch/refine';
import { searchBounds, searchRange, SEARCH_MARGIN_CENTS, windowSize, type PitchSearch } from './pitch/search';

export { estimatePitch, pitchNear, refinePitch, searchBounds, searchRange, windowSize };
export type { NearPitch, PitchEstimate, PitchSearch };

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
