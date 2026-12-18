import { realSpectrum, symmetricHann } from '../signal/fft';

/** Zero-padded FFT size: 0.046 Hz per bin at 48 kHz. */
const N = 1 << 20;
/** Default search half-width: a string near its known referenceHz (one-take calibration, recalibration). */
export const SEARCH_CENTS = 150;
const PARTIALS = 8;
/** Partial k of a stiff string may sit a little sharp: the best of +0, +5, +10, +15 cents counts. */
const STIFF_CENTS = [0, 5, 10, 15];

/**
 * Fundamental of one string from a segment of its ringing (spike `calibrate.measure_f0`):
 * symmetric Hann + FFT zero-padded to 2^20 → log magnitude; harmonic-sum search every cent within ±`searchCents` of
 * `guessHz` (partials 1..8, each the best of +0..+15 cents); then the strongest bin within ±20 cents of the winner,
 * refined by a parabola through the log magnitudes around it.
 * `searchCents`: 150 around a known referenceHz; the wizard uses 600 around a layout prior. Keep it under
 * 1200 − |prior error|, or the sub-octave wins (sympathetic strings fill its odd partials, critic #1).
 * A window wider than 150 cents also holds the fifth below (2f/3: its partials 3, 6 are the string's 2, 4), which won
 * on string 20 of strings-1-21.wav for any prior 200–500 cents low. There each candidate also loses the log magnitude
 * half-way between its partials (k − ½)·f, k ≥ 2: real partials of f sit exactly there for 2f/3, not for f.
 * Measured on that take: ±600 around the layout note shifted −500…+500 cents → 21/21 right (without it 17/21 at −500).
 * Not used at 150, so the one-take calibration stays as the spike measured it.
 */
export function measurePitch(segment: Float32Array, sampleRate: number, guessHz: number, searchCents = SEARCH_CENTS): number {
  const w = symmetricHann(segment.length);
  const frame = new Float64Array(Math.min(segment.length, N));
  for (let i = 0; i < frame.length; i++) frame[i] = segment[i] * w[i];
  const spec = new Float64Array(N / 2 + 1);
  realSpectrum(frame, N, spec);
  const df = sampleRate / N;
  let max = 0;
  for (let i = 0; i < spec.length; i++) if (spec[i] > max) max = spec[i];
  const eps = 1e-9 * max;
  const log = new Float64Array(spec.length);
  for (let i = 0; i < spec.length; i++) log[i] = Math.log(spec[i] + eps);
  const at = (f: number) => {
    const pos = f / df;
    const i = Math.floor(pos);
    if (i < 0) return log[0];
    if (i >= log.length - 1) return log[log.length - 1];
    return log[i] + (log[i + 1] - log[i]) * (pos - i);
  };

  const contrast = searchCents > SEARCH_CENTS;
  let bestScore = -Infinity;
  let best = guessHz;
  for (let c = -searchCents; c <= searchCents; c++) {
    const f = guessHz * 2 ** (c / 1200);
    let score = 0;
    for (let k = 1; k <= PARTIALS; k++) {
      const fk = k * f;
      if (fk > sampleRate / 2 - 100) break;
      let m = -Infinity;
      for (const d of STIFF_CENTS) m = Math.max(m, at(fk * 2 ** (d / 1200)));
      score += m;
      if (contrast && k >= 2) score -= at(fk - f / 2);
    }
    if (score > bestScore) [bestScore, best] = [score, f];
  }

  const lo = Math.ceil((best * 2 ** (-20 / 1200)) / df);
  const hi = Math.ceil((best * 2 ** (20 / 1200)) / df);
  let i = lo;
  for (let k = lo; k < hi; k++) if (spec[k] > spec[i]) i = k;
  const a = Math.log(spec[i - 1] + 1e-20);
  const b = Math.log(spec[i] + 1e-20);
  const c = Math.log(spec[i + 1] + 1e-20);
  const den = a - 2 * b + c;
  const p = den !== 0 ? (0.5 * (a - c)) / den : 0;
  return i * df + p * df;
}
