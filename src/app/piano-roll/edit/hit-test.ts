import type { RollModel } from '../model/roll-model';
import { noteBox, rowAt, type Box, type RollLayout } from '../view/layout';
import { firstVisible, timeOf } from '../view/time-window';

/** A note under the pointer; `edge` = on its right end (drag = duration). */
export interface NoteHit {
  id: string;
  edge: boolean;
}

/** Extra px around a note that still count as on it (short notes and graces are thin). */
const SLOP = 2;
/** Width of the right-edge handle, px (at most a third of the note). */
const EDGE = 6;

/** The note under (x, y): the whole row height counts; of overlapping notes the one starting last wins. */
export function noteAt(model: RollModel, l: RollLayout, x: number, y: number): NoteHit | null {
  const row = rowAt(l, y);
  if (row < 0 || row >= l.rowCount) return null;
  const t = timeOf(l.win, x);
  let hit: NoteHit | null = null;
  for (let i = firstVisible(model.notes, model.longest, t - SLOP / l.win.pxPerSec); i < model.notes.length; i++) {
    const n = model.notes[i];
    if (n.t0 > t + SLOP / l.win.pxPerSec) break;
    if (n.row !== row) continue;
    const b = noteBox(n, l);
    if (x < b.x - SLOP || x > b.x + b.w + SLOP) continue;
    const handle = Math.min(EDGE, b.w / 3);
    hit = { id: n.id, edge: !n.grace && x >= b.x + b.w - handle };
  }
  return hit;
}

/** Ids of the notes a marquee rectangle touches (any overlap). */
export function notesIn(model: RollModel, l: RollLayout, r: Box): string[] {
  const x0 = Math.min(r.x, r.x + r.w);
  const x1 = Math.max(r.x, r.x + r.w);
  const y0 = Math.min(r.y, r.y + r.h);
  const y1 = Math.max(r.y, r.y + r.h);
  const tEnd = timeOf(l.win, x1);
  const ids: string[] = [];
  for (let i = firstVisible(model.notes, model.longest, timeOf(l.win, x0)); i < model.notes.length; i++) {
    const n = model.notes[i];
    if (n.t0 > tEnd) break;
    const b = noteBox(n, l);
    if (b.x <= x1 && b.x + b.w >= x0 && b.y <= y1 && b.y + b.h >= y0) ids.push(n.id);
  }
  return ids;
}
