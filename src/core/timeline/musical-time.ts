import { Fraction, type Score, type System } from '../score';

/**
 * Playback seconds (at 100 % tempo) ↔ musical time, by the same rule buildTimeline uses (step 3): seconds =
 * quarters × 60 / tempoBpm on one axis, systems are consecutive stretches of it (systemTimes = their starts).
 * Seconds are approximate (pixels); the way back to an exact Fraction is always through a grid inside one system,
 * so positions in the Score stay exact and on that system's beat grid.
 */

export function secondsAt(score: Score, at: Fraction): number {
  return (Fraction.toNumber(at) * 60) / score.tempoBpm;
}

/** Quarters (not exact) at a playback second. */
export function quartersAt(score: Score, seconds: number): number {
  return (seconds * score.tempoBpm) / 60;
}

/** The system playing at that second (the first one before 0, the last one after the end). */
export function systemAtSeconds(score: Score, seconds: number): System {
  const q = quartersAt(score, seconds);
  let found = score.systems[0];
  for (const s of score.systems) {
    if (Fraction.toNumber(s.start) <= q + 1e-9) found = s;
    else break;
  }
  return found;
}

export interface SnapOptions {
  /** Grid of this system (default: the system at `seconds`). The grid starts at the system start: system.start + k·step. */
  system?: System;
  /** 'round' = nearest grid point (moves, ends), 'floor' = the cell the point is in (new notes). Default 'round'. */
  mode?: 'round' | 'floor';
  /** Keep the result inside the system: start ≤ t ≤ end (default true). Off for note ends that may grow a system. */
  clamp?: boolean;
}

/** Playback second → exact grid point in quarters. `step` is the grid in quarters (1/2 = ♪, 1/3 = triplet ♪). */
export function snapSeconds(score: Score, seconds: number, step: Fraction, opts: SnapOptions = {}): Fraction {
  const system = opts.system ?? systemAtSeconds(score, seconds);
  const offset = (quartersAt(score, seconds) - Fraction.toNumber(system.start)) / Fraction.toNumber(step);
  const k = opts.mode === 'floor' ? Math.floor(offset + 1e-9) : Math.round(offset);
  const at = Fraction.add(system.start, Fraction.mul(step, Fraction.of(k)));
  if (opts.clamp === false) return at;
  return Fraction.min(system.end, Fraction.max(system.start, at));
}
