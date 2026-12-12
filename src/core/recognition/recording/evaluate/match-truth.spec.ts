import { assign, clusterWindows, matchTruth } from './match-truth';

/** Port of spikes/recording-transcribe/tests/test_score.py. */
describe('matchTruth (spike score.py)', () => {
  const n = (string: number, onset: number, cluster = 0) => ({ string, onset, cluster });

  it('identical = 100 %', () => {
    const t = [n(1, 1.0), n(4, 1.1), n(6, 1.2)];
    expect(matchTruth(t, t)).toMatchObject({ found: 3, extra: 0, foundPct: 100 });
  });

  it('tolerance is 50 ms inclusive', () => {
    expect(matchTruth([n(1, 1.0), n(2, 2.0)], [n(1, 1.049), n(2, 2.051)])).toMatchObject({ found: 1, extra: 1 });
  });

  it('wrong string = a miss plus an extra', () => {
    expect(matchTruth([n(9, 1.0)], [n(10, 1.0)])).toMatchObject({ found: 0, extra: 1 });
  });

  it('one prediction hits one note', () => {
    expect(matchTruth([n(4, 1.0), n(4, 1.04)], [n(4, 1.02)])).toMatchObject({ found: 1, extra: 0 });
    expect(matchTruth([n(4, 1.0)], [n(4, 1.0), n(4, 1.01)])).toMatchObject({ found: 1, extra: 1 });
  });

  it('matching beats greedy nearest-first', () => {
    expect(matchTruth([n(7, 1.0), n(7, 1.06)], [n(7, 1.04), n(7, 1.1)]).found).toBe(2);
  });

  it('ignore windows drop predictions', () => {
    expect(matchTruth([n(1, 1.0)], [n(1, 1.0), n(5, 52.0)], [{ start: 51.5, end: 52.5 }])).toMatchObject({ found: 1, extra: 0 });
  });

  it('error median in ms', () => {
    expect(matchTruth([n(1, 1), n(2, 2), n(3, 3)], [n(1, 1.01), n(2, 1.99), n(3, 3.02)]).errMedianMs).toBeCloseTo(10, 3);
  });

  it('cluster reading ignores the order inside a chord', () => {
    const truth = [n(1, 1.0, 0), n(4, 1.2, 0), n(6, 3.0, 1)];
    const pred = [n(4, 1.0), n(1, 1.2), n(6, 3.0)];
    expect(matchTruth(truth, pred).found).toBe(1);
    const w = clusterWindows(truth);
    expect(matchTruth(truth, pred, [], 0.05, w).found).toBe(3);
    expect(w.get(0)![0]).toBeCloseTo(0.95, 12);
    expect(w.get(0)![1]).toBeCloseTo(1.25, 12);
  });

  it('no predictions', () => {
    expect(matchTruth([n(1, 1.0)], [])).toMatchObject({ found: 0, extra: 0, foundPct: 0 });
  });

  it('assign = brute-force optimum on small rectangular matrices', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const best = (c: number[][]): number => {
      const [rows, cols] = [c.length, c[0].length];
      const go = (i: number, used: Set<number>): number =>
        i === Math.min(rows, cols) && rows <= cols
          ? 0
          : rows <= cols
            ? Math.min(...[...Array(cols).keys()].filter((j) => !used.has(j)).map((j) => c[i][j] + go(i + 1, new Set([...used, j]))))
            : best(c[0].map((_, j) => c.map((r) => r[j])));
      return go(0, new Set());
    };
    for (const [r, k] of [[3, 3], [2, 4], [4, 2], [3, 5]]) {
      const c = Array.from({ length: r }, () => Array.from({ length: k }, () => Math.round(rnd() * 100)));
      const pairs = assign(c);
      expect(pairs).toHaveLength(Math.min(r, k));
      expect(pairs.reduce((s, [a, b]) => s + c[a][b], 0)).toBe(best(c));
    }
  });
});
