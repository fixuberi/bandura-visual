import { band, forEachBandFrame } from '../signal/band-spectrum';

const MAX_SWEEPS = 60;
const TOLERANCE = 1e-7;

export interface Activations {
  /** Rows (templates) × frames, row-major: how much of each template every frame holds. */
  readonly h: Float32Array;
  readonly rows: number;
  readonly frames: number;
  /** Seconds per frame. */
  readonly dt: number;
}

/**
 * Every frame of the band spectrogram as a non-negative mix of the templates (spike `activations`, scipy `nnls`):
 * min ‖W·h − s‖ with h ≥ 0, solved on the Gram matrix G = W·Wᵀ by projected coordinate descent, warm-started from
 * the previous frame (≤ 60 sweeps, stops when the total step < 1e-7). The sustain of earlier notes is part of the mix,
 * so it does not hide a new note. Streams frames; `progress(fraction)` every ~2 %.
 */
export function activations(
  x: Float32Array,
  sampleRate: number,
  templates: { matrix: Float64Array; rows: number; bins: number },
  progress?: (fraction: number) => void,
): Activations {
  const b = band(x.length, sampleRate);
  const { matrix: W, rows: k, bins } = templates;
  if (bins !== b.bins) throw new Error(`templates have ${bins} bins, the spectrogram ${b.bins}`);
  const G = new Float64Array(k * k);
  for (let i = 0; i < k; i++) {
    for (let j = 0; j < k; j++) {
      let s = 0;
      for (let q = 0; q < bins; q++) s += W[i * bins + q] * W[j * bins + q];
      G[i * k + j] = s;
    }
  }
  const h = new Float32Array(k * b.frames);
  const cur = new Float64Array(k);
  const rhs = new Float64Array(k);
  const step = Math.max(1, Math.floor(b.frames / 50));
  forEachBandFrame(x, b, (t, s) => {
    for (let i = 0; i < k; i++) {
      let v = 0;
      const row = i * bins;
      for (let q = 0; q < bins; q++) v += W[row + q] * s[q];
      rhs[i] = v;
    }
    for (let sweep = 0; sweep < MAX_SWEEPS; sweep++) {
      let moved = 0;
      for (let i = 0; i < k; i++) {
        let g = -rhs[i];
        const row = i * k;
        for (let j = 0; j < k; j++) g += G[row + j] * cur[j];
        const v = Math.max(0, cur[i] - g / G[row + i]);
        moved += Math.abs(v - cur[i]);
        cur[i] = v;
      }
      if (moved < TOLERANCE) break;
    }
    for (let i = 0; i < k; i++) h[i * b.frames + t] = cur[i];
    if (progress && t % step === 0) progress(t / b.frames);
  });
  return { h, rows: k, frames: b.frames, dt: b.dt };
}
