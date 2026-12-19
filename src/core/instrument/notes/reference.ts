import { MY_BANDURA } from '../presets/my-bandura';
import { equalTemperedHz } from './suggest';

/**
 * Where the wizard searches a string before it is measured (no Instrument needed):
 *   layoutPrior   X1: where to search for string `order` before its note is set — the note «Моя бандура» has on that
 *                 order, equal-tempered at transposition T (the wizard searches ±600 cents around it)
 * What a string stores (`referenceHz`, W3 / W10) lives in notes/targets.ts: the preset is built with it, so it cannot
 * import this file back.
 */

/** ET Hz of the layout note of string `order` (1…21) at transposition T. Throws on an unknown order. */
export function layoutPrior(order: number, transposition: number): number {
  const s = MY_BANDURA.strings.find((x) => x.order === order);
  if (!s) throw new Error(`немає струни ${order}`);
  return equalTemperedHz(s.writtenMidi, transposition);
}
