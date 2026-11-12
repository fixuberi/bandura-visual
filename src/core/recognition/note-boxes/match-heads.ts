import type { OmrHead, OmrSheet, OmrStaff } from './omr-sheet';
import type { NotePlace } from './note-layout';

/** How far (interlines) a head may lie from where the MusicXML puts its note. Measured error: ≤ 0.4. */
const X_TOLERANCE = 2;

/**
 * Note places → heads of the .omr, one head per note at most:
 *   staff    system (page order, `systemOffset` for later mvt parts of the page) → `<part id = Pk>` → k-th staff
 *   head     same staff position, |x − head.x| ≤ 2 interlines; pairs taken globally nearest first.
 *            A note left over (an 8va line moves the written head an octave) may take a head an octave away.
 */
export function matchHeads(sheet: OmrSheet, places: readonly NotePlace[], systemOffset: number): Map<Element, OmrHead> {
  const tol = X_TOLERANCE * sheet.interline;
  const staffOf = (p: NotePlace): OmrStaff | undefined =>
    sheet.systems[systemOffset + p.system]?.parts.find((x) => x.id === p.part)?.staves[p.staffNo - 1];

  const out = new Map<Element, OmrHead>();
  const taken = new Set<OmrHead>();
  for (const octave of [0, 7]) {
    const pairs: { place: NotePlace; head: OmrHead; d: number }[] = [];
    for (const place of places) {
      if (out.has(place.el)) continue;
      for (const head of staffOf(place)?.heads ?? []) {
        if (taken.has(head) || Math.abs(head.pitch - place.position) !== octave) continue;
        const d = Math.abs(head.x - place.x);
        if (d <= tol) pairs.push({ place, head, d });
      }
    }
    pairs.sort((a, b) => a.d - b.d);
    for (const { place, head } of pairs) {
      if (out.has(place.el) || taken.has(head)) continue;
      out.set(place.el, head);
      taken.add(head);
    }
  }
  return out;
}
