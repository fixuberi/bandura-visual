/**
 * scipy.signal.find_peaks(x, height, distance) — the subset the spike uses, same rules:
 *   local maxima (a flat top counts once, at its middle; the first and last sample never), then `x ≥ height`,
 *   then `distance`: from the highest peak down, every lower peak closer than `distance` samples is dropped.
 */
export function findPeaks(x: ArrayLike<number>, height = -Infinity, distance = 1): number[] {
  const n = x.length;
  let peaks: number[] = [];
  let i = 1;
  while (i < n - 1) {
    if (x[i - 1] < x[i]) {
      let ahead = i + 1;
      while (ahead < n - 1 && x[ahead] === x[i]) ahead++;
      if (x[ahead] < x[i]) {
        peaks.push((i + ahead - 1) >> 1);
        i = ahead;
      }
    }
    i++;
  }
  peaks = peaks.filter((p) => x[p] >= height);
  const d = Math.ceil(distance);
  if (d <= 1 || peaks.length < 2) return peaks;
  const keep = new Uint8Array(peaks.length).fill(1);
  const order = peaks.map((_, k) => k).sort((a, b) => x[peaks[a]] - x[peaks[b]] || a - b);
  for (let r = order.length - 1; r >= 0; r--) {
    const j = order[r];
    if (!keep[j]) continue;
    for (let k = j - 1; k >= 0 && peaks[j] - peaks[k] < d; k--) keep[k] = 0;
    for (let k = j + 1; k < peaks.length && peaks[k] - peaks[j] < d; k++) keep[k] = 0;
  }
  return peaks.filter((_, k) => keep[k]);
}

/** numpy `percentile(x, q)` with linear interpolation. */
export function percentile(x: ArrayLike<number>, q: number): number {
  const a = Float64Array.from(x).sort();
  if (!a.length) return NaN;
  const pos = (q / 100) * (a.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.min(a.length - 1, lo + 1);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
}
