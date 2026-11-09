import type { Line, StringDef } from '../../../core/instrument';

/**
 * Everything drawn around a string that is NOT the string itself: its name label and the short tail from the
 * bridge down to the tailpiece. Derived from the preset geometry; only the SVG uses it.
 */
export interface DrawnString {
  def: StringDef;
  line: Line;
  tail: Line;
  label: { x: number; y: number; anchor: 'start' | 'middle'; transform: string | null };
}

/** The SVG viewBox: pixel coordinates of inputs/bandura-narodna-drawing.jpg, cropped to the front view. */
export const VIEW_BOX = { x: 50, y: 60, width: 590, height: 1185 };
/** Tailpiece («бляшка»): strings end in a row of holes along its top. */
export const TAILPIECE = { x: 196, y: 1158, width: 276, height: 46, holesY: 1170, firstHoleX: 212, lastHoleX: 462 };
/** Bunty names are written along the neck at this height. */
const BUNTY_LABEL_Y = 340;
/** Other names sit this far beyond the peg, on the string's own line. */
const PEG_LABEL_GAP = 15;

export function drawStrings(strings: readonly StringDef[]): DrawnString[] {
  const n = strings.length;
  return strings.map((def, i) => {
    const g = def.geometry;
    const holeX = TAILPIECE.firstHoleX + ((TAILPIECE.lastHoleX - TAILPIECE.firstHoleX) * i) / Math.max(1, n - 1);
    return {
      def,
      line: g,
      tail: { x1: g.x2, y1: g.y2, x2: holeX, y2: TAILPIECE.holesY },
      label: def.group === 'bunty' ? alongNeck(g) : beyondPeg(g),
    };
  });
}

/** Rotated text reading upwards, centred on the string. */
function alongNeck(g: Line): DrawnString['label'] {
  const x = g.x1 + ((g.x2 - g.x1) * (BUNTY_LABEL_Y - g.y1)) / (g.y2 - g.y1) + 3.5;
  return { x, y: BUNTY_LABEL_Y, anchor: 'middle', transform: `rotate(-90 ${x} ${BUNTY_LABEL_Y})` };
}

/** Horizontal text past the peg, continuing the string's direction outwards. */
function beyondPeg(g: Line): DrawnString['label'] {
  const len = Math.hypot(g.x1 - g.x2, g.y1 - g.y2) || 1;
  const ux = (g.x1 - g.x2) / len;
  const uy = (g.y1 - g.y2) / len;
  return { x: g.x1 + ux * PEG_LABEL_GAP, y: g.y1 + uy * PEG_LABEL_GAP + 4, anchor: ux > 0.35 ? 'start' : 'middle', transform: null };
}
