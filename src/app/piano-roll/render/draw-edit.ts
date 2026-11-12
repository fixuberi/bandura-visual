import type { Box, RollLayout } from '../view/layout';
import { noteBox } from '../view/layout';
import { firstVisible, timeOf, xOf } from '../view/time-window';
import { fillAlpha, line, type RollFrame } from './draw-roll';

/** What «Редагувати» adds to a frame. Colours: ink only (selection outline, grid, ghosts). */
export interface EditOverlay {
  /** Grid lines, seconds (piano-roll/edit/plan.ts gridTimes). */
  grid: number[];
  selection: ReadonlySet<string>;
  /** Move being dragged: selected notes drawn shifted (snapped seconds, rows). */
  shift: { dt: number; dRows: number } | null;
  /** Duration being dragged: the note's new end. */
  resize: { id: string; t1: number } | null;
  marquee: Box | null;
}

/** 'under' = grid lines below the notes; 'over' = selection, ghosts and marquee above them. */
export function drawEditOverlay(ctx: CanvasRenderingContext2D, f: RollFrame, e: EditOverlay, l: RollLayout, layer: 'under' | 'over'): void {
  const c = f.colors;
  const rowsBottom = l.rowsTop + l.rowH * l.rowCount;
  if (layer === 'under') {
    for (const t of e.grid) {
      const x = Math.round(xOf(l.win, t)) + 0.5;
      line(ctx, c.ink, 0.1, x, l.rowsTop, x, rowsBottom);
    }
    return;
  }

  const { model, win } = f;
  const end = timeOf(win, win.left + win.width);
  const shiftT = e.shift?.dt ?? 0;
  ctx.strokeStyle = c.ink;
  for (let i = firstVisible(model.notes, model.longest, win.start - Math.max(0, shiftT)); i < model.notes.length; i++) {
    const n = model.notes[i];
    if (n.t0 > end - Math.min(0, shiftT)) break;
    const resized = e.resize?.id === n.id;
    if (!e.selection.has(n.id) && !resized) continue;
    const b = noteBox(n, l);
    ctx.globalAlpha = 1;
    ctx.lineWidth = 2;
    ctx.setLineDash([]);
    ctx.strokeRect(b.x - 1, b.y - 1, b.w + 2, b.h + 2);
    let ghost: Box | null = null;
    if (e.shift && e.selection.has(n.id)) ghost = noteBox({ ...n, row: n.row + e.shift.dRows, t0: n.t0 + e.shift.dt, t1: n.t1 + e.shift.dt }, l);
    else if (resized) ghost = noteBox({ ...n, t1: e.resize!.t1 }, l);
    if (ghost) {
      fillAlpha(ctx, c.ink, 0.15, ghost.x, ghost.y, ghost.w, ghost.h);
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 2]);
      ctx.strokeRect(ghost.x + 0.5, ghost.y + 0.5, ghost.w - 1, ghost.h - 1);
      ctx.setLineDash([]);
    }
  }

  if (e.marquee) {
    const m = e.marquee;
    fillAlpha(ctx, c.ink, 0.06, m.x, m.y, m.w, m.h);
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(m.x + 0.5, m.y + 0.5, m.w, m.h);
    ctx.setLineDash([]);
  }
  ctx.globalAlpha = 1;
}
