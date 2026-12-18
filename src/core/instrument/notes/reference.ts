import { MY_BANDURA } from '../presets/my-bandura';
import { equalTemperedHz } from './suggest';

/**
 * Hz the wizard works with before a string is measured, and what it stores after (no Instrument needed):
 *   referenceHz   W3 / W10: equal temperament of the note at the bandura's transposition, moved by the whole
 *                 instrument's offset (`suggestNotes(...).offsetCents` of the take, or of the existing references)
 *   layoutPrior   X1: where to search for string `order` before its note is set — the note «Моя бандура» has on that
 *                 order, equal-tempered at transposition T (the wizard searches ±600 cents around it)
 */

/** `equalTemperedHz(writtenMidi, transposition)` moved by `offsetCents`. */
export function referenceHz(writtenMidi: number, transposition: number, offsetCents: number): number {
  return equalTemperedHz(writtenMidi, transposition) * 2 ** (offsetCents / 1200);
}

/** ET Hz of the layout note of string `order` (1…21) at transposition T. Throws on an unknown order. */
export function layoutPrior(order: number, transposition: number): number {
  const s = MY_BANDURA.strings.find((x) => x.order === order);
  if (!s) throw new Error(`немає струни ${order}`);
  return equalTemperedHz(s.writtenMidi, transposition);
}
