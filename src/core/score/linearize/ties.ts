import { Fraction } from '../model/fraction';

export interface Tieable {
  staffNo: number;
  pitchMidi: number;
  start: Fraction;
  duration: Fraction;
  tieStart: boolean;
  tieStop: boolean;
  grace?: unknown;
}

/**
 * Tied notes → one note (O9: a plucked string is not plucked again).
 * A tie-stop note joins the open tie-start of the same pitch (same staff preferred) that ends exactly where it starts.
 * Input: one part's notes; output keeps order of the survivors.
 */
export function mergeTies<T extends Tieable>(notes: T[]): T[] {
  const open = new Map<string, T>();
  const key = (pitch: number, at: Fraction, staffNo?: number) =>
    `${pitch}@${Fraction.toString(at)}${staffNo === undefined ? '' : `#${staffNo}`}`;
  const dropped = new Set<T>();
  const sorted = [...notes].filter((n) => !n.grace).sort((a, b) => Fraction.cmp(a.start, b.start));

  for (const n of sorted) {
    if (n.tieStop) {
      const k = [key(n.pitchMidi, n.start, n.staffNo), key(n.pitchMidi, n.start)].find((k) => open.has(k));
      const head = k ? open.get(k)! : undefined;
      if (head) {
        removeOpen(open, head);
        head.duration = Fraction.add(head.duration, n.duration);
        head.tieStart = n.tieStart;
        dropped.add(n);
        if (head.tieStart) addOpen(open, head, key);
        continue;
      }
    }
    if (n.tieStart) addOpen(open, n, key);
  }
  return notes.filter((n) => !dropped.has(n));
}

function addOpen<T extends Tieable>(open: Map<string, T>, n: T, key: (p: number, at: Fraction, s?: number) => string) {
  const end = Fraction.add(n.start, n.duration);
  open.set(key(n.pitchMidi, end, n.staffNo), n);
  if (!open.has(key(n.pitchMidi, end))) open.set(key(n.pitchMidi, end), n);
}

function removeOpen<T>(open: Map<string, T>, n: T) {
  for (const [k, v] of open) if (v === n) open.delete(k);
}
