/**
 * Where Audiveris drew each note of its MusicXML, in sheet pixels — enough to find the notehead, not a box itself.
 * Audiveris writes the layout in tenths of the page it read (10 tenths = one interline) without page margins:
 *
 *   system x0   = <print><system-layout><system-margins><left-margin> of the system's first measure
 *   measure x   = x0 + widths of the earlier measures of that system (each part has its own widths)
 *   note x      = measure x + <note default-x>  ≈ left edge of the notehead (±5 px on «Про Супруна»)
 *   px / tenth  = <scaling> millimeters / tenths × 300 dpi / 25.4 (Audiveris: 40 tenths = 4 interlines at 300 dpi)
 *
 * The vertical layout (top-system-distance, staff-distance…) drifts by up to an interline down a page (rounding,
 * skew), so y is not taken from here: the staff (system + part + staff number) and the staff position (from pitch
 * and clef) identify the head instead.
 */

export interface NotePlace {
  readonly el: Element;
  /** 0-based system of this document. */
  readonly system: number;
  /** MusicXML part number: "P2" → 2 (null when the id has another form). */
  readonly part: number | null;
  /** 1-based staff of the part. */
  readonly staffNo: number;
  /** Left edge of the head, sheet px. */
  readonly x: number;
  /** Staff position as Audiveris counts it: 0 = middle line, +1 = half a line lower. */
  readonly position: number;
}

const STEPS = 'CDEFGAB';
const kids = (el: Element, tag?: string) => Array.from(el.children).filter((c) => !tag || c.tagName === tag);
const kid = (el: Element | undefined | null, tag: string) => (el ? kids(el, tag)[0] : undefined);
const num = (el: Element | undefined | null, tag: string) => {
  const t = kid(el, tag)?.textContent?.trim();
  return t ? Number(t) : undefined;
};

interface Clef {
  /** Staff position of the clef's reference line. */
  linePos: number;
  /** Diatonic number (octave × 7 + step) of the note on that line. */
  refDia: number;
}

const TREBLE: Clef = { linePos: 2, refDia: 4 * 7 + 4 };
const BASS: Clef = { linePos: -2, refDia: 3 * 7 + 3 };

function readClef(c: Element): Clef {
  const sign = kid(c, 'sign')?.textContent?.trim();
  const line = num(c, 'line');
  const octave = num(c, 'clef-octave-change') ?? 0;
  const base = sign === 'F' ? { ...BASS, line: line ?? 4 } : sign === 'C' ? { linePos: 0, refDia: 4 * 7, line: line ?? 3 } : { ...TREBLE, line: line ?? 2 };
  return { linePos: (3 - base.line) * 2, refDia: base.refDia + 7 * octave };
}

/** Pixels per tenth from <defaults><scaling>; `fallback` (interline / 10) when the file has none. */
export function pixelsPerTenth(doc: Document, fallback: number): number {
  const scaling = doc.getElementsByTagName('scaling')[0];
  const mm = num(scaling, 'millimeters');
  const tenths = num(scaling, 'tenths');
  return mm && tenths ? ((mm / tenths) * 300) / 25.4 : fallback;
}

/** Every pitched note with default-x, and how many systems the document has. */
export function notePlaces(doc: Document, pxPerTenth: number): { places: NotePlace[]; systems: number } {
  const places: NotePlace[] = [];
  const parts = kids(doc.documentElement, 'part');
  const lefts: (number | undefined)[] = [];
  let systems = 0;

  // System left margins: the first part that states one for that system.
  const systemsOf = parts.map((part) => splitSystems(kids(part, 'measure')));
  systemsOf.forEach((list) =>
    list.forEach((measures, s) => {
      const left = num(kid(kid(kid(measures[0], 'print'), 'system-layout'), 'system-margins'), 'left-margin');
      if (lefts[s] === undefined && left !== undefined) lefts[s] = left;
    }),
  );

  parts.forEach((part, pi) => {
    const idMatch = /^P(\d+)$/.exec(part.getAttribute('id') ?? '');
    const partNo = idMatch ? Number(idMatch[1]) : null;
    const clefs = new Map<number, Clef>();
    const list = systemsOf[pi];
    systems = Math.max(systems, list.length);
    list.forEach((measures, s) => {
      let mx = lefts[s] ?? 0;
      for (const m of measures) {
        for (const el of kids(m)) {
          if (el.tagName === 'attributes') {
            for (const c of kids(el, 'clef')) clefs.set(Number(c.getAttribute('number') ?? 1), readClef(c));
            continue;
          }
          if (el.tagName !== 'note') continue;
          const pitch = kid(el, 'pitch');
          const dx = el.getAttribute('default-x');
          if (!pitch || dx === null || kid(el, 'rest')) continue;
          const staffNo = num(el, 'staff') ?? 1;
          const clef = clefs.get(staffNo) ?? (staffNo === 1 ? TREBLE : BASS);
          const dia = (num(pitch, 'octave') ?? 4) * 7 + Math.max(0, STEPS.indexOf(kid(pitch, 'step')?.textContent?.trim() ?? 'C'));
          places.push({
            el,
            system: s,
            part: partNo,
            staffNo,
            x: (mx + Number(dx)) * pxPerTenth,
            position: clef.linePos - (dia - clef.refDia),
          });
        }
        mx += Number(m.getAttribute('width') ?? 0);
      }
    });
  });
  return { places, systems };
}

/** Measures grouped by system: <print new-system|new-page> starts the next one. */
function splitSystems(measures: Element[]): Element[][] {
  const out: Element[][] = [];
  measures.forEach((m, i) => {
    const p = kid(m, 'print');
    if (i === 0 || p?.getAttribute('new-system') === 'yes' || p?.getAttribute('new-page') === 'yes') out.push([]);
    out[out.length - 1].push(m);
  });
  return out;
}
