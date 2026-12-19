import { autocorrelate } from '../../recognition/recording/signal/fft';
import { searchBounds, type PitchSearch } from './search';

/**
 * MPM (McLeod & Wyvill 2005) on one frame:
 *   r(τ)      signed autocorrelation via FFT (`autocorrelate`, zero-padded to ≥ 2W: linear, not circular)
 *   m(τ)      Σ_{j < W − τ} x[j]² + x[j + τ]², from 2·Σx² down, one step per lag
 *   n(τ)      NSDF = 2r(τ) / m(τ) ∈ [−1, 1]; 1 = the frame repeats exactly after τ samples
 *   key max   in each run of n > 0 inside the searched lags, its highest local maximum (interior: n(τ−1) < n(τ) ≥ n(τ+1))
 *   pick      full range: the shortest-lag key maximum ≥ KEY_MAX × the highest one (MPM: a period's multiples score
 *             about as high, the shortest is the pitch); around a prior: the highest key maximum (PRIOR_KEY_MAX = 1),
 *             because ±600 c holds no octave but does hold 4f/3 and 4f/5, which score 0.8–0.9 on a string whose
 *             4th partial dominates (string 1: fundamental −32 dB) and won 59 / 4959 readings of strings-1-21.wav at 0.9
 *   peak      parabola through n(τ−1..τ+1) → τ*, clarity = its height
 *   gates     RMS < MIN_RMS → null (silence); clarity < `minClarity` (MIN_CLARITY) → null (noise, decayed string, chord
 *             mush). The tracker's lock votes pass a lower one (track/tracker.ts VOTE_CLARITY): they must agree anyway
 * Returns the period's Hz: on a stiff string it is pulled towards the strong upper partials (critic #7) — see refine.ts.
 */
export interface PitchEstimate {
  readonly hz: number;
  /** NSDF at the picked lag (parabola peak), ≤ 1. */
  readonly clarity: number;
  /** RMS of the frame (full scale = 1). */
  readonly rms: number;
}

/** Tuned on strings-1-21.wav, full range: 0.9 → s2 an octave up at +43…+63 ms; 0.95 → 21/21 right at +43…+300 ms. */
export const KEY_MAX = 0.95;
export const PRIOR_KEY_MAX = 1;
/** −60 dBFS; the room under strings-1-21.wav sits at ≈ −57 dBFS, and the clarity gate rejects it. */
export const MIN_RMS = 1e-3;
/** 0.85: below it, string 1's late decay (−44 dBFS) picks 4f/3 or 4f/5; noise and 50 Hz hum stay far below. */
export const MIN_CLARITY = 0.85;

interface Scratch {
  readonly acf: Float64Array;
  readonly nsdf: Float64Array;
}
const scratch = new Map<number, Scratch>();

function buffers(w: number): Scratch {
  let s = scratch.get(w);
  if (!s) scratch.set(w, (s = { acf: new Float64Array(w), nsdf: new Float64Array(w) }));
  return s;
}

/** Hz of one frame (length = W, `windowSize`), or null below the RMS / clarity gates or with no peak in the search. */
export function estimatePitch(
  frame: ArrayLike<number>,
  sampleRate: number,
  search: PitchSearch,
  keyMax = 'priorHz' in search ? PRIOR_KEY_MAX : KEY_MAX,
  minClarity = MIN_CLARITY,
): PitchEstimate | null {
  const w = frame.length;
  let energy = 0;
  for (let i = 0; i < w; i++) energy += frame[i] * frame[i];
  const rms = Math.sqrt(energy / Math.max(1, w));
  if (!(rms >= MIN_RMS)) return null;

  const { minHz, maxHz } = searchBounds(search);
  const tauLo = Math.max(2, Math.floor(sampleRate / maxHz));
  const tauHi = Math.min(w - 2, Math.ceil(sampleRate / minHz));
  if (tauHi <= tauLo) return null;

  let n = 4;
  while (n < 2 * w) n <<= 1;
  const { acf, nsdf } = buffers(w);
  const lags = tauHi + 2;
  autocorrelate(frame, n, lags === acf.length ? acf : acf.subarray(0, lags));
  let m = 2 * energy;
  nsdf[0] = 1;
  for (let t = 1; t < lags; t++) {
    const a = frame[t - 1];
    const b = frame[w - t];
    m -= a * a + b * b;
    nsdf[t] = m > 0 ? (2 * acf[t]) / m : 0;
  }

  // Key maxima: the best interior local maximum of each positive run within [tauLo, tauHi].
  const keys: number[] = [];
  let best = -1;
  for (let t = tauLo; t <= tauHi; t++) {
    const v = nsdf[t];
    if (v <= 0) {
      if (best >= 0) keys.push(best);
      best = -1;
      continue;
    }
    if (v > nsdf[t - 1] && v >= nsdf[t + 1] && (best < 0 || v > nsdf[best])) best = t;
  }
  if (best >= 0) keys.push(best);
  if (keys.length === 0) return null;
  let top = 0;
  for (const t of keys) top = Math.max(top, nsdf[t]);
  const pick = keys.find((t) => nsdf[t] >= keyMax * top)!;

  const a = nsdf[pick - 1];
  const b = nsdf[pick];
  const c = nsdf[pick + 1];
  const den = a - 2 * b + c;
  const d = den < 0 ? (0.5 * (a - c)) / den : 0;
  const clarity = b - 0.25 * (a - c) * d;
  if (!(clarity >= minClarity)) return null;
  return { hz: sampleRate / (pick + d), clarity: Math.min(1, clarity), rms };
}
