import type { Line, StringGroup } from './model';

/** Every bandura has 21 strings (D39). */
export const STRING_COUNT = 21;

/** What the order of a string alone decides: its id, its group and where it is drawn. Never stored (N8). */
export interface StringPlace {
  readonly id: string;
  /** 1-based, bass → treble. */
  readonly order: number;
  readonly group: StringGroup;
  readonly geometry: Line;
}

/**
 * The fixed layout: 5 bunty + 2 pidbasky + 14 prystrunky.
 *
 * Geometry: one straight line per string, in pixels of the drawing
 * `.claude/new-feature-planning/bandura-visual-prd/inputs/bandura-narodna-drawing.jpg` (855 × 1280) — the SVG in
 * app/bandura uses the same coordinates as its viewBox, so these numbers can be checked against the drawing.
 *   (x1, y1) — top: the nut for bunty; the tuning peg on the right shoulder for pidbasky and prystrunky.
 *   (x2, y2) — bottom: where the string meets the curved bridge.
 * Bunty run down the neck; pegs 6–21 follow the shoulder curve, spaced 24 → 29 like the drawing's annotations.
 */
const TABLE: [StringGroup, Line][] = [
  ['bunty', line(230, 274, 214, 1100)], // 1
  ['bunty', line(242, 274, 228, 1100)], // 2
  ['bunty', line(254, 274, 242, 1100)], // 3
  ['bunty', line(266, 274, 256, 1100)], // 4
  ['bunty', line(278, 274, 270, 1100)], // 5
  ['pidbasky', line(311, 507, 286, 1100)], // 6
  ['pidbasky', line(336.7, 529.7, 300, 1099.6)], // 7
  ['prystrunky', line(366.3, 548.1, 316, 1097.6)], // 8
  ['prystrunky', line(395.3, 568.4, 331.4, 1094)], // 9
  ['prystrunky', line(423.5, 590.7, 346.8, 1089.2)], // 10
  ['prystrunky', line(451.3, 614.1, 362.2, 1083.5)], // 11
  ['prystrunky', line(477.4, 640.2, 377.6, 1077.6)], // 12
  ['prystrunky', line(504.7, 665.8, 393, 1071.9)], // 13
  ['prystrunky', line(528.4, 695.4, 408.4, 1067)], // 14
  ['prystrunky', line(549.5, 727.5, 423.8, 1063.2)], // 15
  ['prystrunky', line(566.5, 762.5, 439.2, 1060.8)], // 16
  ['prystrunky', line(579.9, 799.6, 454.6, 1060)], // 17
  ['prystrunky', line(590.8, 838.1, 470, 1060.6)], // 18
  ['prystrunky', line(598.5, 877.8, 485.4, 1062.7)], // 19
  ['prystrunky', line(602.2, 918.6, 500.8, 1066.7)], // 20
  ['prystrunky', line(601, 960, 516.2, 1073.2)], // 21
];

function line(x1: number, y1: number, x2: number, y2: number): Line {
  return { x1, y1, x2, y2 };
}

/** `LAYOUT[order - 1]`, bass → treble. */
export const LAYOUT: readonly StringPlace[] = TABLE.map(([group, geometry], i) => ({ id: stringId(i + 1), order: i + 1, group, geometry }));

/** The id of the string with this order, on every bandura. */
export function stringId(order: number): string {
  return `s${order}`;
}
