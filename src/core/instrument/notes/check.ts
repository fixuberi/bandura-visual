import { STRING_COUNT } from '../layout';
import { noteName } from './names';

/** Written MIDI notes a wizard row may have (C1 … C7). */
export const NOTE_MIN = 24;
export const NOTE_MAX = 96;

export interface NoteProblem {
  /** The strings (orders) to mark in the table; both of a pair. Empty for a problem of the whole list. */
  readonly orders: readonly number[];
  /** Ukrainian, for the user. */
  readonly message: string;
}

/**
 * The wizard's check of its note column (W8, critic #10), stricter than `checkInstrument` on purpose: that one also runs
 * on every stored row, this one only on what the user is about to save. `writtenMidi[i]` = string of order i + 1.
 * Problems: not 21 rows; a row without a note; a note outside MIDI 24–96; two strings on one note; a string not higher
 * than the nearest set string below it. Empty = the notes can be saved.
 */
export function checkNotes(writtenMidi: readonly (number | null)[]): NoteProblem[] {
  const problems: NoteProblem[] = [];
  if (writtenMidi.length !== STRING_COUNT) {
    problems.push({ orders: [], message: `Має бути ${STRING_COUNT} струна, а не ${writtenMidi.length}.` });
  }
  const firstWith = new Map<number, number>();
  let below: { order: number; midi: number } | null = null;
  writtenMidi.forEach((m, i) => {
    const order = i + 1;
    if (m === null || !Number.isInteger(m)) {
      problems.push({ orders: [order], message: `Струна ${order}: не вибрано ноту.` });
      return;
    }
    if (m < NOTE_MIN || m > NOTE_MAX) problems.push({ orders: [order], message: `Струна ${order}: нота поза допустимим діапазоном.` });
    const same = firstWith.get(m);
    if (same !== undefined) {
      problems.push({ orders: [same, order], message: `Струни ${same} і ${order} мають однакову ноту («${noteName(m)}»).` });
    } else {
      firstWith.set(m, order);
      if (below && m < below.midi) {
        problems.push({
          orders: [below.order, order],
          message: `Струна ${order} («${noteName(m)}») нижча за струну ${below.order} («${noteName(below.midi)}»): ноти мають зростати від 1 до ${STRING_COUNT}.`,
        });
      }
    }
    below = { order, midi: m };
  });
  return problems;
}
