import { Fraction } from '../../model/fraction';
import type { Note, Staff } from '../../model/score';

const isPowerOfTwo = (d: number) => d > 0 && (d & (d - 1)) === 0;

/**
 * Tuplet mark for a duration (export writes the note type from it): the note's own tuplet while the value still fits
 * it, else 3:2 for a triplet value (denominator divisible by 3), else none.
 */
export function tupletFor(duration: Fraction, current?: Note['tuplet']): Note['tuplet'] {
  if (current && isPowerOfTwo(Fraction.mul(duration, Fraction.of(current.actual, current.normal)).d)) return current;
  if (isPowerOfTwo(duration.d)) return undefined;
  return duration.d % 3 === 0 ? { actual: 3, normal: 2 } : undefined;
}

/** Staff of a new note: middle C and above → treble, below → bass. */
export function staffFor(pitchMidi: number): Staff {
  return pitchMidi >= 60 ? 'treble' : 'bass';
}

/** Voice of a new note: the most used voice number on that staff of the part, else 1. */
export function voiceFor(notes: readonly Note[], partId: string, staff: Staff): number {
  const count = new Map<number, number>();
  for (const n of notes) if (n.partId === partId && n.staff === staff) count.set(n.voice, (count.get(n.voice) ?? 0) + 1);
  let best = 1;
  let most = 0;
  for (const [v, c] of count) if (c > most) [best, most] = [v, c];
  return best;
}

/** A note id not used yet: imported notes are n1, n2, …; new ones continue the numbering. */
export function nextNoteId(notes: readonly Note[]): string {
  let max = 0;
  for (const n of notes) {
    const m = /^n(\d+)$/.exec(n.id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `n${max + 1}`;
}
