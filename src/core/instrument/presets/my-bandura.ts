import type { InstrumentDef, StringSpec } from '../model';
import { normalizeReferences } from '../notes/targets';

/**
 * «Моя бандура» (PRD §3): written notes, about 3 semitones under the names (T = −3). The PRD's measured table is kept
 * below as the source, but it is not stored as is: it sits 6–64 cents flat of equal temperament, unevenly (octave
 * strings 1 and 4 differ by 29 cents), so the tuner would keep octaves out of tune (BV-16 T2, critic #8). The stored
 * `referenceHz` = ET + T + the table's offset (`normalizeReferences`: circular median, −16.4 cents) — the same rule as
 * a wizard bandura and the library's v6 upgrade.
 * Ranges in the table use their midpoint (59–60 → 59.5, 489–492 → 490.5). The library seeds this def once.
 */
const TABLE: [string, number, number][] = [
  // name, written MIDI, measured Hz
  ['Ре', 38, 59.5], // D2
  ['Соль', 43, 82], // G2
  ['Ля', 45, 91], // A2
  ['ре', 50, 121], // D3
  ['соль', 55, 162], // G3
  ['ля', 57, 182], // A3
  ['ре', 62, 244], // D4
  ['мі', 64, 273], // E4
  ['фа', 65, 292], // F4
  ['соль', 67, 326], // G4
  ['ля', 69, 368], // A4
  ['сі♭', 70, 390], // B♭4
  ['до', 72, 435], // C5
  ['ре', 74, 490.5], // D5
  ['мі', 76, 550], // E5
  ['фа', 77, 582], // F5
  ['соль', 79, 657], // G5
  ['ля', 81, 733], // A5
  ['сі♭', 82, 780], // B♭5
  ['до', 84, 870], // C6
  ['ре', 86, 980], // D6
];

/** The PRD table as a def (`referenceHz` = measured Hz): what «Моя бандура» rows stored before library v6. */
export const MY_BANDURA_MEASURED: InstrumentDef = {
  id: 'my-bandura',
  name: 'Моя бандура',
  transposition: -3,
  strings: TABLE.map(([name, writtenMidi, referenceHz], i): StringSpec => ({ order: i + 1, name, writtenMidi, referenceHz })),
};

export const MY_BANDURA: InstrumentDef = normalizeReferences(MY_BANDURA_MEASURED);
