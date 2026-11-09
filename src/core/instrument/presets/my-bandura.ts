import type { InstrumentDef, StringDef, StringGroup } from '../model';

/**
 * «Моя бандура»: 5 bunty + 2 pidbasky + 14 prystrunky, measured Hz (PRD §3).
 * Ranges in the table use their midpoint (59–60 → 59.5, 489–492 → 490.5).
 * Geometry is a PLACEHOLDER (evenly spaced vertical lines); chunk M1c draws the SVG and fills real values.
 */
const TABLE: [StringGroup, string, number, number][] = [
  // group, name, written MIDI, Hz
  ['bunty', 'Ре', 38, 59.5], // D2
  ['bunty', 'Соль', 43, 82], // G2
  ['bunty', 'Ля', 45, 91], // A2
  ['bunty', 'ре', 50, 121], // D3
  ['bunty', 'соль', 55, 162], // G3
  ['pidbasky', 'ля', 57, 182], // A3
  ['pidbasky', 'ре', 62, 244], // D4
  ['prystrunky', 'мі', 64, 273], // E4
  ['prystrunky', 'фа', 65, 292], // F4
  ['prystrunky', 'соль', 67, 326], // G4
  ['prystrunky', 'ля', 69, 368], // A4
  ['prystrunky', 'сі♭', 70, 390], // B♭4
  ['prystrunky', 'до', 72, 435], // C5
  ['prystrunky', 'ре', 74, 490.5], // D5
  ['prystrunky', 'мі', 76, 550], // E5
  ['prystrunky', 'фа', 77, 582], // F5
  ['prystrunky', 'соль', 79, 657], // G5
  ['prystrunky', 'ля', 81, 733], // A5
  ['prystrunky', 'сі♭', 82, 780], // B♭5
  ['prystrunky', 'до', 84, 870], // C6
  ['prystrunky', 'ре', 86, 980], // D6
];

export const MY_BANDURA: InstrumentDef = {
  id: 'my-bandura',
  name: 'Моя бандура',
  strings: TABLE.map(
    ([group, name, writtenMidi, hz], i): StringDef => ({
      id: `s${i + 1}`,
      order: i + 1,
      group,
      name,
      writtenMidi,
      hz,
      geometry: { x1: 10 * (i + 1), y1: 0, x2: 10 * (i + 1), y2: 100 },
    }),
  ),
};
