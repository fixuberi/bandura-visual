/** Longest gap between consecutive grace notes (O10). */
export const GRACE_STEP_MAX = 0.06;

/**
 * O10: the k-th (0-based) of n grace notes sounds (n − k)·Δ before its main note,
 * Δ = min(60 ms, gap to the previous event / n). The main note stays on the beat. Times below 0 clamp to 0.
 * Each grace rings until the next one (or the main note).
 */
export function graceTimes(mainOn: number, index: number, count: number, previousOn: number | undefined) {
  const gap = previousOn === undefined ? Infinity : mainOn - previousOn;
  const step = Math.min(GRACE_STEP_MAX, gap / count);
  const at = (k: number) => Math.max(0, mainOn - (count - k) * step);
  return { tOn: at(index), tOff: at(index + 1) };
}
