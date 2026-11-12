import { Fraction } from '../../model/fraction';
import type { Note, Score, System } from '../../model/score';

/** The system a time belongs to: the last one starting at or before it (the first one for earlier times). */
export function systemAt(systems: readonly System[], at: Fraction): System {
  let found = systems[0];
  for (const s of systems) {
    if (Fraction.cmp(s.start, at) <= 0) found = s;
    else break;
  }
  return found;
}

const end = (n: Note) => Fraction.add(n.start, n.duration);

/**
 * Moves stay inside each note's own system: the shift is clamped so that every moved note keeps
 * system.start ≤ start and end ≤ system.end. A note that already sticks out (a tie merged across a system break)
 * may still move left, never further right.
 */
export function clampShift(score: Score, notes: readonly Note[], by: Fraction): Fraction {
  let lo: Fraction | null = null;
  let hi: Fraction | null = null;
  for (const n of notes) {
    const s = systemAt(score.systems, n.start);
    const nLo = Fraction.min(Fraction.ZERO, Fraction.sub(s.start, n.start));
    const nHi = Fraction.max(Fraction.ZERO, Fraction.sub(s.end, end(n)));
    lo = lo ? Fraction.max(lo, nLo) : nLo;
    hi = hi ? Fraction.min(hi, nHi) : nHi;
  }
  if (!lo || !hi) return Fraction.ZERO;
  return Fraction.min(hi, Fraction.max(lo, by));
}

/**
 * A system is as long as its longest staff: when an edit makes a note end past its system, the system grows and
 * everything after it (systems, notes, time signatures) shifts later by the same amount. Only edited notes count —
 * a note that already stuck out before the edit (a tie over a system break) grows the system only by what it got
 * longer. Systems never shrink: rests are part of their length, and the Score does not store rests.
 */
export function growSystems(before: ReadonlyMap<string, Note>, score: Score, touched: ReadonlySet<string>): Score {
  const growth = new Map<number, Fraction>(); // by position in score.systems
  for (const n of score.notes) {
    if (!touched.has(n.id)) continue;
    const s = systemAt(score.systems, n.start);
    const old = before.get(n.id);
    const limit = old ? Fraction.max(s.end, end(old)) : s.end;
    const need = Fraction.sub(end(n), limit);
    const i = score.systems.indexOf(s);
    if (need.n > 0) growth.set(i, Fraction.max(growth.get(i) ?? Fraction.ZERO, need));
  }
  if (!growth.size) return score;

  /** Total growth of the systems that end at or before `t`. */
  const shiftAt = (t: Fraction): Fraction => {
    let total = Fraction.ZERO;
    for (const [i, g] of growth) if (Fraction.cmp(t, score.systems[i].end) >= 0) total = Fraction.add(total, g);
    return total;
  };
  const systems = score.systems.map((s, i) => {
    const shift = shiftAt(s.start);
    const grown = growth.get(i) ?? Fraction.ZERO;
    return { ...s, start: Fraction.add(s.start, shift), end: Fraction.add(Fraction.add(s.end, shift), grown) };
  });
  const notes = score.notes.map((n) => {
    const shift = shiftAt(n.start);
    return shift.n === 0 ? n : { ...n, start: Fraction.add(n.start, shift) };
  });
  const timeSigs = score.timeSigs?.map((t) => ({ ...t, start: Fraction.add(t.start, shiftAt(t.start)) }));
  return { ...score, systems, notes, ...(timeSigs ? { timeSigs } : {}) };
}

/** New start / duration for some notes of one system (repair/: «зсунути далі», «вирівняти стани»). */
export type Retime = ReadonlyMap<string, { start: Fraction; duration: Fraction }>;

/**
 * Applies `retime` to notes of system `index` and keeps every note in its own system: the system grows by what the
 * retimed notes now stick out past its end (D18: a system is as long as its longest staff, never shrinks), and all
 * later systems and notes (start at or past the old end) shift by that growth. Tuplet marks follow new durations.
 */
export function retimeInSystem(score: Score, index: number, retime: Retime, tuplet: (d: Fraction, cur: Note['tuplet']) => Note['tuplet']): Score {
  const sys = score.systems[index];
  let growth = Fraction.ZERO;
  for (const r of retime.values()) growth = Fraction.max(growth, Fraction.sub(Fraction.add(r.start, r.duration), sys.end));
  const later = (t: Fraction) => Fraction.cmp(t, sys.end) >= 0;
  const notes = score.notes.map((n) => {
    const r = retime.get(n.id);
    if (r) {
      if (Fraction.eq(r.start, n.start) && Fraction.eq(r.duration, n.duration)) return n;
      const { tuplet: old, ...rest } = n;
      const t = n.grace ? old : tuplet(r.duration, old);
      return { ...rest, start: r.start, duration: r.duration, ...(t ? { tuplet: t } : {}) };
    }
    return growth.n > 0 && later(n.start) ? { ...n, start: Fraction.add(n.start, growth) } : n;
  });
  if (growth.n <= 0) return { ...score, notes };
  const systems = score.systems.map((s, i) =>
    i < index ? s : i === index ? { ...s, end: Fraction.add(s.end, growth) } : { ...s, start: Fraction.add(s.start, growth), end: Fraction.add(s.end, growth) },
  );
  const timeSigs = score.timeSigs?.map((t) => (later(t.start) ? { ...t, start: Fraction.add(t.start, growth) } : t));
  return { ...score, systems, notes, ...(timeSigs ? { timeSigs } : {}) };
}
