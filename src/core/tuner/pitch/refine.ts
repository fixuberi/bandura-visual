import { realSpectrum, symmetricHann } from '../../recognition/recording/signal/fft';

/**
 * The fundamental's own peak (T5b fallback, critic #7): the `measurePitch` refine step (measure-pitch.ts) on the
 * string's recent history — symmetric Hann over the last ≤ 0.5 s, FFT zero-padded ×PAD, the strongest bin within
 * ±`cents` of the NSDF estimate, parabola through the log magnitudes. Reads the same bin as the calibration, so the
 * tuner and `measurePitch` agree on stiff strings where the NSDF period is pulled sharp by the upper partials.
 */

/** Longest history used: the tracker passes what it has since the lock, up to this. */
export const REFINE_MAX_SECONDS = 0.5;
/** Default search half-width around the NSDF estimate. */
export const REFINE_CENTS = 50;
/** Zero padding: FFT size ≥ PAD × segment, so the parabola's bias stays well under a cent. */
const PAD = 4;

const spectra = new Map<number, { frame: Float64Array; spec: Float64Array }>();
const windows = new Map<number, Float64Array>();

/**
 * Hz of the spectral peak nearest `hz` (±`cents`) in the last ≤ 0.5 s of `history`; null when the history is shorter
 * than 4 periods or the strongest bin sits on the edge of the search (no peak there).
 */
export function refinePitch(history: ArrayLike<number>, sampleRate: number, hz: number, cents = REFINE_CENTS): number | null {
  const len = Math.min(history.length, Math.round(REFINE_MAX_SECONDS * sampleRate));
  if (!(hz > 0) || len < (4 * sampleRate) / hz) return null;
  let n = 4;
  while (n < PAD * len) n <<= 1;
  let s = spectra.get(n);
  if (!s) spectra.set(n, (s = { frame: new Float64Array(n), spec: new Float64Array(n / 2 + 1) }));
  const { frame, spec } = s;
  let win = windows.get(len);
  if (!win) {
    if (windows.size > 8) windows.clear();
    windows.set(len, (win = symmetricHann(len)));
  }
  const from = history.length - len;
  for (let i = 0; i < len; i++) frame[i] = history[from + i] * win[i];
  frame.fill(0, len);
  realSpectrum(frame, n, spec);

  const df = sampleRate / n;
  const lo = Math.max(1, Math.floor((hz * 2 ** (-cents / 1200)) / df));
  const hi = Math.min(spec.length - 2, Math.ceil((hz * 2 ** (cents / 1200)) / df));
  let i = lo;
  for (let k = lo; k <= hi; k++) if (spec[k] > spec[i]) i = k;
  if (i === lo || i === hi) return null;
  const a = Math.log(spec[i - 1] + 1e-20);
  const b = Math.log(spec[i] + 1e-20);
  const c = Math.log(spec[i + 1] + 1e-20);
  const den = a - 2 * b + c;
  const p = den < 0 ? (0.5 * (a - c)) / den : 0;
  return (i + p) * df;
}
