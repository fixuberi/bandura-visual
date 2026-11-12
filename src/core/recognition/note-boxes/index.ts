/**
 * note-boxes — where is each recognized note on the scan? (M3b)
 *
 *   markNoteBoxes(doc, sheet, {page, systemOffset, image})       one Audiveris MusicXML document of one page
 *     note-layout.ts   MusicXML → each pitched note's system, part, staff, x (default-x + measure + system margin)
 *                      and staff position (pitch + clef); y from the MusicXML drifts, so it is not used
 *     omr-sheet.ts     .omr sheet → noteheads with exact bounds, per system / part / staff
 *     match-heads.ts   note ↔ head: same staff and position, nearest x
 *     → <note bv-scan-box="page x y w h"> (SCAN_BOX_ATTR) in pixels of the PNG Audiveris was given
 *       (scaled if the sheet picture differs from `image`). importMusicXml turns it into Note.scanBox; tied notes
 *       keep the first head (ties merge into the first note).
 *
 * Why the .omr and not only the MusicXML layout: y from top-system-distance / staff-distance drifts by up to an
 * interline towards the bottom of a page (measured on «Про Супруна» p2: −27…+16 px), x is good to ±5 px.
 */
import { SCAN_BOX_ATTR } from '../../score';
import { matchHeads } from './match-heads';
import { notePlaces, pixelsPerTenth } from './note-layout';
import type { OmrSheet } from './omr-sheet';

export { readOmrSheet, type OmrSheet } from './omr-sheet';

export interface BoxOptions {
  /** 1-based page of the scan (Note.scanBox.page). */
  readonly page: number;
  /** Systems of this page already read from earlier documents (Audiveris mvt parts). */
  readonly systemOffset: number;
  /** Size of the stored PNG, when known; boxes are scaled from the sheet picture to it. */
  readonly image?: { readonly width: number; readonly height: number };
}

export interface BoxResult {
  /** Systems in this document (for the next document's offset). */
  readonly systems: number;
  /** Pitched notes with a position in the MusicXML. */
  readonly notes: number;
  readonly boxed: number;
}

/** Marks the notes of `doc` (mutates it) and counts them. Without a sheet only `systems` is counted. */
export function markNoteBoxes(doc: Document, sheet: OmrSheet | null, opts: BoxOptions): BoxResult {
  const { places, systems } = notePlaces(doc, pixelsPerTenth(doc, (sheet?.interline ?? 20) / 10));
  if (!sheet) return { systems, notes: places.length, boxed: 0 };
  const sx = opts.image ? opts.image.width / sheet.width : 1;
  const sy = opts.image ? opts.image.height / sheet.height : 1;
  const heads = matchHeads(sheet, places, opts.systemOffset);
  for (const [el, h] of heads) {
    const box = [h.x * sx, h.y * sy, h.w * sx, h.h * sy].map((v) => Math.round(v * 10) / 10);
    el.setAttribute(SCAN_BOX_ATTR, [opts.page, ...box].join(' '));
  }
  return { systems, notes: places.length, boxed: heads.size };
}
