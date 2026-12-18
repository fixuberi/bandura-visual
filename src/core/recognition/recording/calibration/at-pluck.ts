import { band, forEachBandFrame, N_FFT } from '../signal/band-spectrum';
import { measurePitch, SEARCH_CENTS } from './measure-pitch';

/**
 * What one pluck gives a calibration, shared by the one-take path (`calibrateStrings`) and the wizard's per-string
 * take (`measureString`), so both measure the same way (X3, critic #8):
 *   pitchAt     Hz from 0.2 s after the pluck to `end` (harmonic search around a prior, measure-pitch.ts)
 *   templateAt  mean |STFT| 50–400 ms after the pluck, L2-normalised, on the band of signal/band-spectrum.ts
 *   templateGrid  the Hz grid those templates live on (depends on the sample rate only)
 * Times are seconds into `x`. STFT frames are aligned to the start of `x`: the same pluck in another cut of the same
 * audio gives the same template only when the cut starts on a multiple of the hop (256 samples).
 */

/** Pitch window starts this long after the pluck (past the attack noise). */
export const PITCH_FROM = 0.2;
/** …and ends at most this long after it. */
export const PITCH_TO = 1.5;
/** Template window after the pluck (spike SPANS): past the attack, before high partials die. */
const TEMPLATE_FROM = 0.05;
const TEMPLATE_TO = 0.4;
/** Shorter pitch windows are not measured. */
const MIN_PITCH_SAMPLES = 1024;

/** Hz of the string plucked at `onset`, from onset + 0.2 s to `end` (s); null when that is ≤ 1024 samples. */
export function pitchAt(
  x: Float32Array,
  sampleRate: number,
  onset: number,
  end: number,
  priorHz: number,
  searchCents = SEARCH_CENTS,
): number | null {
  const from = Math.trunc((onset + PITCH_FROM) * sampleRate);
  const to = Math.min(x.length, Math.trunc(end * sampleRate));
  return to - from > MIN_PITCH_SAMPLES ? measurePitch(x.subarray(from, to), sampleRate, priorHz, searchCents) : null;
}

/** Spectrum template of the pluck at `onset` (s), L2-normalised, on `templateGrid(sampleRate)`. */
export function templateAt(x: Float32Array, sampleRate: number, onset: number): number[] {
  const b = band(x.length, sampleRate);
  const first = Math.trunc((onset + TEMPLATE_FROM) / b.dt);
  const last = Math.trunc((onset + TEMPLATE_TO) / b.dt);
  const sum = new Float64Array(b.bins);
  let n = 0;
  forEachBandFrame(x, b, (_t, mag) => {
    for (let k = 0; k < b.bins; k++) sum[k] += mag[k];
    n++;
  }, first, last);
  let norm = 0;
  for (let k = 0; k < b.bins; k++) norm += (sum[k] /= Math.max(1, n)) ** 2;
  norm = Math.sqrt(norm) || 1;
  return Array.from(sum, (v) => v / norm);
}

/** The Hz grid of `templateAt` at this sample rate: FFT bins of the 50 Hz–4 kHz band. */
export function templateGrid(sampleRate: number): { hzStart: number; hzStep: number } {
  const b = band(0, sampleRate);
  return { hzStart: (b.lo * sampleRate) / N_FFT, hzStep: sampleRate / N_FFT };
}
