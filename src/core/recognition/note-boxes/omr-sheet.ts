/**
 * The Audiveris project of one page (`<book>.omr` → `sheet#1/sheet#1.xml`): where each notehead really is.
 * Only what note-boxes needs is read, with regular expressions (the file is ≈ 1.5 MB, mostly glyph run tables,
 * and the renderer has no reason to build a DOM for it):
 *
 *   <picture width height>                  pixel space of the boxes (= the PNG Audiveris was given)
 *   <scale><interline main>                 staff line distance, px
 *   <system id>                             in page order
 *     <part id="k"><staff id="g" …>         part k = MusicXML part "Pk"; g = staff id, unique on the sheet
 *     <head pitch shape staff="g"><bounds x y w h>   pitch = staff position: 0 = middle line, +1 = half a line lower
 */

export interface OmrHead {
  /** Staff position: 0 = middle line, −4 = top line, +4 = bottom line (half-interline steps, down = +). */
  readonly pitch: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface OmrStaff {
  readonly id: number;
  readonly heads: OmrHead[];
}

export interface OmrPart {
  /** Number of the logical part: `<part id="2">` ↔ MusicXML part "P2". */
  readonly id: number;
  readonly staves: OmrStaff[];
}

export interface OmrSystem {
  readonly parts: OmrPart[];
}

export interface OmrSheet {
  readonly width: number;
  readonly height: number;
  readonly interline: number;
  readonly systems: OmrSystem[];
}

const TOKEN = /<(system|part|staff|head)\s([^>]*)>(?:\s*<bounds\s([^>]*?)\s*\/?>)?/g;
const attr = (attrs: string, name: string): number | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}="(-?[\\d.]+)"`).exec(attrs);
  return m ? Number(m[1]) : undefined;
};

/** Throws when the text is not an Audiveris sheet. */
export function readOmrSheet(text: string): OmrSheet {
  const picture = /<picture\s([^>]*)>/.exec(text);
  const width = picture ? attr(picture[1], 'width') : undefined;
  const height = picture ? attr(picture[1], 'height') : undefined;
  if (!width || !height) throw new Error('Audiveris .omr: немає <picture width height>');
  const interlineTag = /<interline\s([^>]*)>/.exec(text);
  const interline = (interlineTag && attr(interlineTag[1], 'main')) || 20;

  const systems: OmrSystem[] = [];
  let system: OmrSystem | null = null;
  let part: OmrPart | null = null;
  const staves = new Map<number, OmrStaff>();
  for (const m of text.matchAll(TOKEN)) {
    const [, tag, attrs, bounds] = m;
    if (tag === 'system') {
      system = { parts: [] };
      systems.push(system);
      part = null;
    } else if (tag === 'part' && system) {
      const id = attr(attrs, 'id');
      if (id === undefined) continue;
      part = { id, staves: [] };
      system.parts.push(part);
    } else if (tag === 'staff' && part) {
      const id = attr(attrs, 'id');
      if (id === undefined || staves.has(id)) continue;
      const staff: OmrStaff = { id, heads: [] };
      staves.set(id, staff);
      part.staves.push(staff);
    } else if (tag === 'head' && bounds) {
      const staff = staves.get(attr(attrs, 'staff') ?? NaN);
      const pitch = attr(attrs, 'pitch');
      const [x, y, w, h] = ['x', 'y', 'w', 'h'].map((k) => attr(bounds, k));
      if (!staff || pitch === undefined || x === undefined || y === undefined || !w || !h) continue;
      staff.heads.push({ pitch, x, y, w, h });
    }
  }
  return { width, height, interline, systems };
}
