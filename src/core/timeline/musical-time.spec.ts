import { Fraction, type Score } from '../score';
import { quartersAt, secondsAt, snapSeconds, systemAtSeconds } from './musical-time';

const q = (n: number, d = 1) => Fraction.of(n, d);

/** Tempo 120 (1 quarter = 0.5 s); the second system starts off the ♪ grid, at 7/3. */
const score: Score = {
  id: 's',
  title: 't',
  tempoBpm: 120,
  systems: [
    { index: 0, page: 1, start: q(0), end: q(7, 3) },
    { index: 1, page: 1, start: q(7, 3), end: q(19, 3) },
  ],
  parts: [{ id: 'P1', role: 'bandura' }],
  notes: [],
  source: 'omr',
};

describe('musical time ↔ seconds', () => {
  it('uses the timeline rule: seconds = quarters × 60 / tempo', () => {
    expect(secondsAt(score, q(3))).toBe(1.5);
    expect(quartersAt(score, 1.5)).toBe(3);
  });

  it('finds the system playing at a second, clamped to the first and last', () => {
    expect(systemAtSeconds(score, -1).index).toBe(0);
    expect(systemAtSeconds(score, 1.1).index).toBe(0);
    expect(systemAtSeconds(score, secondsAt(score, q(7, 3))).index).toBe(1);
    expect(systemAtSeconds(score, 99).index).toBe(1);
  });

  it('snaps to the grid of the system (beats counted from the system start), round or floor', () => {
    const t = secondsAt(score, q(3)); // 2/3 quarter into system 1
    expect(snapSeconds(score, t, q(1, 2))).toEqual(q(17, 6)); // 7/3 + 1/2
    expect(snapSeconds(score, t, q(1, 2), { mode: 'floor' })).toEqual(q(17, 6));
    expect(snapSeconds(score, t, q(1, 3))).toEqual(q(3));
    expect(snapSeconds(score, secondsAt(score, q(2, 3)), q(1, 6))).toEqual(q(2, 3));
    expect(snapSeconds(score, 0.3, q(1, 4), { mode: 'floor' })).toEqual(q(1, 2));
  });

  it('stays inside the system unless told not to; a given system keeps its own grid', () => {
    const first = score.systems[0];
    expect(snapSeconds(score, secondsAt(score, q(3)), q(1), { system: first })).toEqual(q(7, 3));
    expect(snapSeconds(score, secondsAt(score, q(3)), q(1), { system: first, clamp: false })).toEqual(q(3));
    expect(snapSeconds(score, -5, q(1))).toEqual(q(0));
  });
});
