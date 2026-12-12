import { findPeaks, percentile } from '../signal/peaks';
import type { Activations } from './activations';

/** Spike method B defaults (tuned on chords.wav, checked on both halves of it — REPORT.md). */
export const ONSET_PARAMS = {
  /** Rise ≥ rel × the strongest rise of any string within ±30 ms (harmonic ghosts of a loud note are a fraction of it). */
  rel: 0.08,
  /** Rise ≥ floor × the loud level of the take (99th percentile of the summed activations). */
  floor: 0.04,
  /** Activation after ≥ ratio × before: a ringing string must really be re-plucked. */
  ratio: 1.5,
  /** Frames (43 ms at 48 kHz): half the STFT window — the activation has fully risen / not yet started. */
  lag: 8,
  /** Frames: «before» = max over lag..memory frames back (beating of a ringing string is not a pluck). */
  memory: 16,
  /** Seconds between two onsets of one string. */
  minGap: 0.12,
  /** An onset moves to the nearest flux peak within ±40 ms; none there → not a pluck. */
  snap: 0.04,
  /** Window of the «strongest rise nearby», seconds each side. */
  near: 0.03,
} as const;

export type OnsetParams = { -readonly [K in keyof typeof ONSET_PARAMS]: number };

export interface DetectedOnset {
  /** Row of the activation matrix = index into the calibration's strings. */
  readonly row: number;
  /** Seconds, rounded to 0.1 ms. */
  readonly onset: number;
  /** Rise relative to the take's loud level. */
  readonly strength: number;
}

/**
 * Per-string onsets (spike `detect`): rise(t) = H(t + lag) − max H(t − memory … t − lag), clipped at 0; a peak of a
 * string's rise (≥ floor·scale, ≥ minGap apart) is kept if it passes `rel` and `ratio`, then snaps to the nearest
 * spectral-flux peak within ±snap. Only the string rows (all but the last, the noise row) are searched.
 * Sorted by onset (stable: equal onsets keep string order).
 */
export function detectOnsets(a: Activations, flux: readonly number[], params: Partial<OnsetParams> = {}): DetectedOnset[] {
  const p: OnsetParams = { ...ONSET_PARAMS, ...params };
  const strings = a.rows - 1;
  const n = a.frames;
  const H = a.h;
  const sum = new Float64Array(n);
  for (let s = 0; s < strings; s++) for (let t = 0; t < n; t++) sum[t] += H[s * n + t];
  const scale = percentile(sum, 99) + 1e-9;

  const after = new Float64Array(strings * n);
  const before = new Float64Array(strings * n);
  const rise = new Float64Array(strings * n);
  const riseMax = new Float64Array(n);
  for (let s = 0; s < strings; s++) {
    const o = s * n;
    for (let t = 0; t + p.lag < n; t++) after[o + t] = H[o + t + p.lag];
    for (let k = p.lag; k <= p.memory; k++) {
      for (let t = k; t < n; t++) if (H[o + t - k] > before[o + t]) before[o + t] = H[o + t - k];
    }
    for (let t = 0; t < n; t++) {
      const r = Math.max(after[o + t] - before[o + t], 0);
      rise[o + t] = r;
      if (r > riseMax[t]) riseMax[t] = r;
    }
  }
  const w = Math.max(1, Math.trunc(p.near / a.dt));
  const localMax = new Float64Array(n);
  for (let t = 0; t < n; t++) {
    let m = 0;
    for (let u = Math.max(0, t - w); u <= Math.min(n - 1, t + w); u++) if (riseMax[u] > m) m = riseMax[u];
    localMax[t] = m;
  }

  const notes: DetectedOnset[] = [];
  const distance = Math.max(1, Math.trunc(p.minGap / a.dt));
  for (let s = 0; s < strings; s++) {
    const o = s * n;
    const row = rise.subarray(o, o + n);
    for (const t of findPeaks(row, p.floor * scale, distance)) {
      if (row[t] < p.rel * localMax[t] || after[o + t] < p.ratio * before[o + t]) continue;
      const time = t * a.dt;
      let best: number | null = null;
      for (const f of flux) {
        const d = Math.abs(f - time);
        if (d <= p.snap && (best === null || d < Math.abs(best - time))) best = f;
      }
      if (best === null) continue; // an activation rise with no attack in the waveform: beating / decay, not a pluck
      notes.push({ row: s, onset: Math.round(best * 1e4) / 1e4, strength: Math.round((row[t] / scale) * 1000) / 1000 });
    }
  }
  return notes.sort((x, y) => x.onset - y.onset);
}
