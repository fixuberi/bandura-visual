import type { RollNote } from '../model/roll-model';
import { xOf, type TimeWindow } from './time-window';

/** Where the rows are on the canvas (CSS px) in the frame that was painted last. */
export interface RollLayout {
  win: TimeWindow;
  /** y of the first row (below the ruler and the voice lane). */
  rowsTop: number;
  rowH: number;
  rowCount: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A note's rectangle — the one draw-roll paints and the editor hits. Graces are lower and may be very short. */
export function noteBox(n: Pick<RollNote, 'row' | 't0' | 't1' | 'grace'>, l: RollLayout): Box {
  const h = n.grace ? l.rowH * 0.42 : l.rowH * 0.78;
  const x = xOf(l.win, n.t0);
  return {
    x,
    y: l.rowsTop + n.row * l.rowH + (l.rowH - h) / 2,
    w: Math.max(n.grace ? 3 : 4, xOf(l.win, n.t1) - x - 1),
    h,
  };
}

/** Row under y; −1 above the rows (ruler, voice lane), rowCount and more below. */
export function rowAt(l: RollLayout, y: number): number {
  return y < l.rowsTop ? -1 : Math.floor((y - l.rowsTop) / l.rowH);
}
