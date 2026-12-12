/**
 * How good a transcription is (spike `score.py`, gate MR.1): predicted (string, onset) notes against a hand-made truth.
 * A hit = same string and |onset error| ≤ 50 ms. Per string the pairing is a minimum-cost bipartite matching (Hungarian
 * on |dt|, pairs outside the window forbidden) — one prediction hits one truth note at most, and a greedy nearest-first
 * pairing could lose a hit. Predictions inside an `ignore` window count neither as hits nor as extras.
 * `windows` replaces onset ± tol per truth note (the «cluster» reading: anywhere inside its chord).
 */
export const MATCH_TOLERANCE = 0.05;

export interface TimedString {
  readonly string: number;
  readonly onset: number;
}

export interface MatchResult {
  readonly found: number;
  readonly total: number;
  /** Percent, one decimal. */
  readonly foundPct: number;
  readonly extra: number;
  readonly errMedianMs: number;
  readonly misses: TimedString[];
  readonly extras: TimedString[];
}

export function matchTruth(
  truth: readonly TimedString[],
  preds: readonly TimedString[],
  ignore: readonly { start: number; end: number }[] = [],
  tol = MATCH_TOLERANCE,
  windows?: ReadonlyMap<number, [number, number]>,
): MatchResult {
  const kept = preds.filter((p) => !ignore.some((w) => w.start <= p.onset && p.onset <= w.end));
  const matched = new Set<number>();
  const missed = new Set(truth.map((_, i) => i));
  const errors: number[] = [];
  const strings = new Set([...truth.map((n) => n.string), ...kept.map((p) => p.string)]);
  for (const s of strings) {
    const ti = truth.flatMap((n, i) => (n.string === s ? [i] : []));
    const pi = kept.flatMap((p, j) => (p.string === s ? [j] : []));
    if (!ti.length || !pi.length) continue;
    const cost = ti.map((i) => {
      const c = truth[i].onset;
      const [lo, hi] = windows?.get(i) ?? [c - tol, c + tol];
      return pi.map((j) => (lo - 1e-9 <= kept[j].onset && kept[j].onset <= hi + 1e-9 ? Math.abs(kept[j].onset - c) : FORBIDDEN));
    });
    for (const [a, b] of assign(cost)) {
      if (cost[a][b] >= FORBIDDEN) continue;
      matched.add(pi[b]);
      missed.delete(ti[a]);
      errors.push(1000 * (kept[pi[b]].onset - truth[ti[a]].onset));
    }
  }
  const abs = errors.map(Math.abs).sort((x, y) => x - y);
  const median = abs.length ? (abs.length % 2 ? abs[(abs.length - 1) / 2] : (abs[abs.length / 2 - 1] + abs[abs.length / 2]) / 2) : NaN;
  const found = errors.length;
  return {
    found,
    total: truth.length,
    foundPct: truth.length ? Math.round((1000 * found) / truth.length) / 10 : 0,
    extra: kept.length - matched.size,
    errMedianMs: Math.round(median * 10) / 10,
    misses: [...missed].map((i) => truth[i]).sort((x, y) => x.onset - y.onset),
    extras: kept.filter((_, j) => !matched.has(j)).sort((x, y) => x.onset - y.onset),
  };
}

/** score.py `cluster_windows`: each truth note may start anywhere in its chord cluster (first − tol … last + tol). */
export function clusterWindows(truth: readonly (TimedString & { cluster: number })[], tol = MATCH_TOLERANCE): Map<number, [number, number]> {
  const span = new Map<number, [number, number]>();
  for (const n of truth) {
    const [lo, hi] = span.get(n.cluster) ?? [n.onset, n.onset];
    span.set(n.cluster, [Math.min(lo, n.onset), Math.max(hi, n.onset)]);
  }
  return new Map(truth.map((n, i) => [i, [span.get(n.cluster)![0] - tol, span.get(n.cluster)![1] + tol]]));
}

const FORBIDDEN = 1e6;

/**
 * Minimum-cost assignment of a rectangular matrix (scipy `linear_sum_assignment`): returns min(rows, cols) pairs
 * [row, col]. Hungarian method with potentials (O(n²m)), rows ≤ cols; a taller matrix is transposed.
 */
export function assign(cost: readonly (readonly number[])[]): [number, number][] {
  const rows = cost.length;
  const cols = rows ? cost[0].length : 0;
  if (!rows || !cols) return [];
  if (rows > cols) return assign(cols === 0 ? [] : cost[0].map((_, j) => cost.map((r) => r[j]))).map(([a, b]) => [b, a]);
  const INF = Infinity;
  const u = new Float64Array(rows + 1);
  const v = new Float64Array(cols + 1);
  const p = new Int32Array(cols + 1); // p[j] = row (1-based) assigned to column j
  const way = new Int32Array(cols + 1);
  for (let i = 1; i <= rows; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(cols + 1).fill(INF);
    const used = new Uint8Array(cols + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = INF;
      let j1 = 0;
      for (let j = 1; j <= cols; j++) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) {
          minv[j] = cur;
          way[j] = j0;
        }
        if (minv[j] < delta) {
          delta = minv[j];
          j1 = j;
        }
      }
      for (let j = 0; j <= cols; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const out: [number, number][] = [];
  for (let j = 1; j <= cols; j++) if (p[j]) out.push([p[j] - 1, j - 1]);
  return out.sort((a, b) => a[0] - b[0]);
}
