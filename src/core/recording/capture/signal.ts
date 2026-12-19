/** Pure helpers on captured samples: peak, meter scale, chunk assembly. */

/** A sample at or beyond this magnitude counts as clipped (converters saturate at ±1.0). */
export const CLIP_LEVEL = 0.999;

/** Largest |sample| in the chunk (0 for an empty one). */
export function peakOf(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

/** Root mean square of the chunk, linear (0 for an empty one). */
export function rmsOf(samples: Float32Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/** Joins chunks into one array of `total` samples (total = sum of chunk lengths). */
export function assemble(chunks: readonly Float32Array[], total: number): Float32Array {
  const out = new Float32Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Peak amplitude → 0..1 meter position on a dB scale: `floorDb` (default −60 dBFS) → 0, 0 dBFS → 1. */
export function meterFraction(peak: number, floorDb = -60): number {
  if (!(peak > 0)) return 0;
  return Math.min(1, Math.max(0, 1 - (Math.log10(Math.min(peak, 1)) * 20) / floorDb));
}
