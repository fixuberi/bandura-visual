// Spike S3: can method B's per-frame NNLS run in the renderer (plain JS, no WASM)?
// node bench/nnls_bench.mjs out/bench   — reads W (k x bins), S (frames x bins), scipy's H (frames x k) from python.
// NNLS on the Gram matrix (k = 22): projected coordinate descent, warm start from the previous frame.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'out/bench';
const { bins, frames, k, audio_seconds } = JSON.parse(readFileSync(join(dir, 'shape.json'), 'utf8'));
const f32 = (n) => { const b = readFileSync(join(dir, n)); return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4); };
const W = f32('W.f32'), S = f32('S.f32'), Href = f32('H.f32');

const t0 = performance.now();
const G = new Float64Array(k * k);
for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
  let s = 0; for (let b = 0; b < bins; b++) s += W[i * bins + b] * W[j * bins + b]; G[i * k + j] = s;
}
const H = new Float32Array(frames * k);
const h = new Float64Array(k), rhs = new Float64Array(k), grad = new Float64Array(k);
const SWEEPS = 60;
for (let t = 0; t < frames; t++) {
  const off = t * bins;
  for (let i = 0; i < k; i++) { let s = 0; for (let b = 0; b < bins; b++) s += W[i * bins + b] * S[off + b]; rhs[i] = s; }
  for (let it = 0; it < SWEEPS; it++) {
    let moved = 0;
    for (let i = 0; i < k; i++) {
      let g = -rhs[i]; for (let j = 0; j < k; j++) g += G[i * k + j] * h[j];
      const v = Math.max(0, h[i] - g / G[i * k + i]); moved += Math.abs(v - h[i]); h[i] = v;
    }
    if (moved < 1e-7) break;
  }
  for (let i = 0; i < k; i++) H[t * k + i] = h[i];
}
const ms = performance.now() - t0;
let num = 0, den = 0;
for (let i = 0; i < H.length; i++) { num += (H[i] - Href[i]) ** 2; den += Href[i] ** 2; }
console.log(`frames ${frames}, k ${k}, bins ${bins}: ${ms.toFixed(0)} ms for ${audio_seconds.toFixed(1)} s audio ` +
  `(${(ms / audio_seconds * 60 / 1000).toFixed(2)} s per minute); relative error vs scipy ${Math.sqrt(num / den).toExponential(2)}`);
