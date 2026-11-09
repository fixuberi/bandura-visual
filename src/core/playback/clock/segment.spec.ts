import { positionAt, type Segment, TimeMap } from './segment';

const seg = (p: Partial<Segment>): Segment => ({
  t0: 0,
  p0: 0,
  rate: 1,
  loopFrom: 0,
  loopTo: 0,
  end: 100,
  ...p,
});

describe('positionAt', () => {
  it('moves at the tempo factor from t0 and holds p0 before it', () => {
    const s = seg({ t0: 10, p0: 2, rate: 0.5 });
    expect(positionAt(s, 9)).toBe(2);
    expect(positionAt(s, 14)).toBeCloseTo(4, 12);
  });

  it('stops at the end without a loop; rate 0 never moves (also with t0 = -Infinity)', () => {
    expect(positionAt(seg({ end: 5 }), 7)).toBe(5);
    expect(positionAt(seg({ t0: -Infinity, p0: 3, rate: 0 }), 1e6)).toBe(3);
  });

  it('wraps loopTo → loopFrom, also when starting before the loop', () => {
    const s = seg({ p0: 0, loopFrom: 2, loopTo: 4 });
    expect(positionAt(s, 3.5)).toBeCloseTo(3.5, 12);
    expect(positionAt(s, 4.5)).toBeCloseTo(2.5, 12);
    expect(positionAt(s, 8.25)).toBeCloseTo(2.25, 12); // second lap
    const fast = seg({ p0: 2, rate: 1.5, loopFrom: 2, loopTo: 4 });
    expect(positionAt(fast, 2)).toBeCloseTo(3, 12); // 3 s of travel = 1.5 laps
  });

  it('ignores a loop that lies behind the start', () => {
    expect(positionAt(seg({ p0: 5, loopFrom: 1, loopTo: 3 }), 2)).toBeCloseTo(7, 12);
  });
});

describe('TimeMap', () => {
  it('tempo change mid-play: earlier (still audible) times follow the old segment', () => {
    const map = new TimeMap(seg({ t0: -Infinity, rate: 0 }));
    map.push(seg({ t0: 1, p0: 0, rate: 1 }));
    const p = map.positionAt(3); // 2
    map.push(seg({ t0: 3, p0: p, rate: 0.5 }));
    expect(map.positionAt(0.5)).toBe(0);
    expect(map.positionAt(2.5)).toBeCloseTo(1.5, 12);
    expect(map.positionAt(5)).toBeCloseTo(3, 12); // 2 + 2 s × 0.5
  });

  it('tempo change inside a loop keeps the lap', () => {
    const loop = { loopFrom: 1, loopTo: 3 };
    const map = new TimeMap(seg({ t0: 0, p0: 0, rate: 1, ...loop }));
    const p = map.positionAt(4); // 0 → 3 in 3 s, wrap to 1, +1 s → 2
    expect(p).toBeCloseTo(2, 12);
    map.push(seg({ t0: 4, p0: p, rate: 0.25, ...loop }));
    expect(map.positionAt(7)).toBeCloseTo(2.75, 12);
    expect(map.positionAt(10)).toBeCloseTo(1.5, 12); // 2 + 1.5 = 3.5 → wraps to 1.5
  });

  it('a later push drops segments that would start after it; reset forgets history', () => {
    const map = new TimeMap(seg({ t0: -Infinity, rate: 0 }));
    map.push(seg({ t0: 5, p0: 10, rate: 1 }));
    map.push(seg({ t0: 4, p0: 20, rate: 1 }));
    expect(map.positionAt(6)).toBeCloseTo(22, 12);
    map.reset(seg({ t0: -Infinity, p0: 7, rate: 0 }));
    expect(map.positionAt(6)).toBe(7);
    expect(map.latest().p0).toBe(7);
  });
});
