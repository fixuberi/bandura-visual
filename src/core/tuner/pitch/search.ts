import type { TunerTarget } from '../../instrument';

/**
 * Where the estimator looks, and over how many samples.
 *   PitchSearch   full range {minHz, maxHz} (deciding the lock: `searchRange(targets)`) or around a prior
 *                 {priorHz, cents} (locked / «Вручну»: ±600 c, so the octave and the fifth below are outside it)
 *   windowSize    W = 2048 at 48 kHz, scaled by the rate; grown only when the lowest searched Hz needs a longer frame
 */
export type PitchSearch = { readonly minHz: number; readonly maxHz: number } | { readonly priorHz: number; readonly cents: number };

/** Margin around the targets for the full-range search and the prior search (critic #3). */
export const SEARCH_MARGIN_CENTS = 600;

/** W at 48 kHz: right string 21/21 at +73 ms after the onset (critic #5); 4096 would miss the 100 ms (T8). */
const W_48K = 2048;

/** The longest lag needs this much overlap: W ≥ OVERLAP × maxLag, i.e. the frame holds 1.75 periods of the lowest Hz. */
const OVERLAP = 1.75;

/** Lowest target − 600 c … highest target + 600 c. */
export function searchRange(targets: readonly TunerTarget[], cents = SEARCH_MARGIN_CENTS): { minHz: number; maxHz: number } {
  if (targets.length === 0) throw new Error('searchRange: no targets');
  let lo = Infinity;
  let hi = 0;
  for (const t of targets) {
    lo = Math.min(lo, t.targetHz);
    hi = Math.max(hi, t.targetHz);
  }
  const k = 2 ** (cents / 1200);
  return { minHz: lo / k, maxHz: hi * k };
}

/** {minHz, maxHz} of either search. */
export function searchBounds(search: PitchSearch): { minHz: number; maxHz: number } {
  if ('priorHz' in search) {
    const k = 2 ** (search.cents / 1200);
    return { minHz: search.priorHz / k, maxHz: search.priorHz * k };
  }
  return { minHz: search.minHz, maxHz: search.maxHz };
}

/**
 * Frame length for `estimatePitch`: round(2048 × rate / 48 000), or ceil(1.75 × rate / minHz) when the lowest searched
 * Hz needs more. «Моя бандура»: lowest target 61.2 Hz − 600 c = 43.2 Hz → 1943 at 48 kHz → stays 2048 (a bandura
 * transposed an octave down would grow to ≈ 3900, ≈ 81 ms: T8 then logged, critic #5).
 */
export function windowSize(sampleRate: number, minHz?: number): number {
  const base = Math.round((W_48K * sampleRate) / 48000);
  if (minHz === undefined || !(minHz > 0)) return base;
  return Math.max(base, Math.ceil((OVERLAP * sampleRate) / minHz));
}
