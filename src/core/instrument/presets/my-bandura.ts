import type { InstrumentDef, Line, StringDef, StringGroup } from '../model';

/**
 * «Моя бандура»: 5 bunty + 2 pidbasky + 14 prystrunky, measured Hz (PRD §3).
 * Ranges in the table use their midpoint (59–60 → 59.5, 489–492 → 490.5).
 *
 * Geometry: one straight line per string, in pixels of the drawing
 * `.claude/new-feature-planning/bandura-visual-prd/inputs/bandura-narodna-drawing.jpg` (855 × 1280) — the SVG in
 * app/bandura uses the same coordinates as its viewBox, so these numbers can be checked against the drawing.
 *   (x1, y1) — top: the nut for bunty; the tuning peg on the right shoulder for pidbasky and prystrunky.
 *   (x2, y2) — bottom: where the string meets the curved bridge.
 * Bunty run down the neck; pegs 6–21 follow the shoulder curve, spaced 24 → 29 like the drawing's annotations.
 */
const TABLE: [StringGroup, string, number, number, Line][] = [
  // group, name, written MIDI, Hz, geometry
  ['bunty', 'Ре', 38, 59.5, line(230, 274, 214, 1100)], // D2
  ['bunty', 'Соль', 43, 82, line(242, 274, 228, 1100)], // G2
  ['bunty', 'Ля', 45, 91, line(254, 274, 242, 1100)], // A2
  ['bunty', 'ре', 50, 121, line(266, 274, 256, 1100)], // D3
  ['bunty', 'соль', 55, 162, line(278, 274, 270, 1100)], // G3
  ['pidbasky', 'ля', 57, 182, line(311, 507, 286, 1100)], // A3
  ['pidbasky', 'ре', 62, 244, line(336.7, 529.7, 300, 1099.6)], // D4
  ['prystrunky', 'мі', 64, 273, line(366.3, 548.1, 316, 1097.6)], // E4
  ['prystrunky', 'фа', 65, 292, line(395.3, 568.4, 331.4, 1094)], // F4
  ['prystrunky', 'соль', 67, 326, line(423.5, 590.7, 346.8, 1089.2)], // G4
  ['prystrunky', 'ля', 69, 368, line(451.3, 614.1, 362.2, 1083.5)], // A4
  ['prystrunky', 'сі♭', 70, 390, line(477.4, 640.2, 377.6, 1077.6)], // B♭4
  ['prystrunky', 'до', 72, 435, line(504.7, 665.8, 393, 1071.9)], // C5
  ['prystrunky', 'ре', 74, 490.5, line(528.4, 695.4, 408.4, 1067)], // D5
  ['prystrunky', 'мі', 76, 550, line(549.5, 727.5, 423.8, 1063.2)], // E5
  ['prystrunky', 'фа', 77, 582, line(566.5, 762.5, 439.2, 1060.8)], // F5
  ['prystrunky', 'соль', 79, 657, line(579.9, 799.6, 454.6, 1060)], // G5
  ['prystrunky', 'ля', 81, 733, line(590.8, 838.1, 470, 1060.6)], // A5
  ['prystrunky', 'сі♭', 82, 780, line(598.5, 877.8, 485.4, 1062.7)], // B♭5
  ['prystrunky', 'до', 84, 870, line(602.2, 918.6, 500.8, 1066.7)], // C6
  ['prystrunky', 'ре', 86, 980, line(601, 960, 516.2, 1073.2)], // D6
];

function line(x1: number, y1: number, x2: number, y2: number): Line {
  return { x1, y1, x2, y2 };
}

export const MY_BANDURA: InstrumentDef = {
  id: 'my-bandura',
  name: 'Моя бандура',
  strings: TABLE.map(
    ([group, name, writtenMidi, hz, geometry], i): StringDef => ({
      id: `s${i + 1}`,
      order: i + 1,
      group,
      name,
      writtenMidi,
      hz,
      geometry,
    }),
  ),
};
