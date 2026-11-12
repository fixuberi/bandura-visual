import type { LoopRange } from '../../../core/playback/contract';
import { formatTime } from '../../text/format-time';
import type { RollModel, RollNote } from '../model/roll-model';
import { noteBox, type RollLayout } from '../view/layout';
import { firstVisible, tickStep, timeOf, xOf, type TimeWindow } from '../view/time-window';
import { drawEditOverlay, type EditOverlay } from './draw-edit';
import type { RollColors } from './roll-colors';
import { drawVoiceLane } from './draw-voice';

/** Layout constants, CSS px. */
export const RULER_H = 18;
export const GUTTER_W = 76;
export const VOICE_LANE_H = 56;
const FONT = '11px "Segoe UI", system-ui, sans-serif';

export interface RollFrame {
  model: RollModel;
  win: TimeWindow;
  now: number;
  loop: LoopRange | null;
  loopOn: boolean;
  /** Loop being dragged right now. */
  draft: LoopRange | null;
  colors: RollColors;
  /** Voice part audible (lane is dimmed when off). */
  voiceOn: boolean;
  /** «Редагувати» (M3a): grid, selection, drag previews; null outside edit mode. */
  edit: EditOverlay | null;
  width: number;
  height: number;
}

/** Height of the voice lane between the ruler and the rows; 0 when the score has no melody. */
export function laneHeight(model: RollModel): number {
  return model.voice ? VOICE_LANE_H : 0;
}

export function rowHeight(model: RollModel, height: number): number {
  return (height - RULER_H - laneHeight(model)) / model.rows.length;
}

/** Rows of a frame: what notes are drawn in and what the editor hits. */
export function rollLayout(model: RollModel, win: TimeWindow, height: number): RollLayout {
  return { win, rowsTop: RULER_H + laneHeight(model), rowH: rowHeight(model, height), rowCount: model.rows.length };
}

/** One full repaint. Cheap: only notes inside the window are visited. */
export function drawRoll(ctx: CanvasRenderingContext2D, f: RollFrame): void {
  const { model, win, colors: c, width, height } = f;
  const layout = rollLayout(model, win, height);
  const { rowH, rowsTop } = layout;

  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
  ctx.fillStyle = c.paper;
  ctx.fillRect(0, 0, width, height);
  ctx.font = FONT;
  ctx.textBaseline = 'middle';

  // Row bands: groups alternate a faint shade; the «поза строєм» row is tinted.
  model.rows.forEach((row, i) => {
    const y = rowsTop + i * rowH;
    if (row.kind === 'missing') fillAlpha(ctx, c.missing, 0.08, 0, y, width, rowH);
    else if (row.kind !== 'prystrunky') fillAlpha(ctx, c.ink, 0.045, 0, y, width, rowH);
    if (i > 0 && row.kind !== model.rows[i - 1].kind) line(ctx, c.ink, 0.35, 0, y, width, y);
    ctx.globalAlpha = 1;
    ctx.fillStyle = row.kind === 'missing' ? c.missing : c.ink;
    ctx.fillText(row.label, 6, y + rowH / 2, GUTTER_W - 10);
  });

  if (model.voice) {
    ctx.fillStyle = c.voice;
    ctx.fillText('голос', 6, RULER_H + VOICE_LANE_H / 2, GUTTER_W - 10);
    ctx.globalAlpha = 1;
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(win.left, 0, win.width, height);
  ctx.clip();

  drawRuler(ctx, f);
  for (const t of model.systemTimes) {
    if (t > 0) line(ctx, c.ink, 0.25, xOf(win, t), RULER_H, xOf(win, t), height, [4, 4]);
  }
  drawLoop(ctx, f);
  if (f.edit) drawEditOverlay(ctx, f, f.edit, layout, 'under');
  drawNotes(ctx, f, layout);
  if (f.edit) drawEditOverlay(ctx, f, f.edit, layout, 'over');
  drawVoiceLane(ctx, f, RULER_H, VOICE_LANE_H);

  const x = xOf(win, f.now);
  line(ctx, c.now, 1, x, 0, x, height);
  ctx.restore();

  line(ctx, c.ink, 0.5, win.left - 0.5, 0, win.left - 0.5, height);
  line(ctx, c.ink, 0.3, 0, RULER_H - 0.5, width, RULER_H - 0.5);
}

function drawRuler(ctx: CanvasRenderingContext2D, { win, colors: c, height }: RollFrame): void {
  const step = tickStep(win.pxPerSec);
  const end = timeOf(win, win.left + win.width);
  ctx.textBaseline = 'middle';
  for (let t = Math.ceil(win.start / step) * step; t <= end; t += step) {
    const x = Math.round(xOf(win, t)) + 0.5;
    line(ctx, c.ink, 0.07, x, RULER_H, x, height);
    line(ctx, c.ink, 0.5, x, RULER_H - 5, x, RULER_H);
    ctx.globalAlpha = 0.7;
    ctx.fillStyle = c.ink;
    ctx.fillText(formatTime(t).replace(/\.0$/, ''), x + 3, RULER_H / 2 - 1);
  }
  ctx.globalAlpha = 1;
}

function drawLoop(ctx: CanvasRenderingContext2D, { win, loop, loopOn, draft, colors: c, height }: RollFrame): void {
  const range = draft ?? loop;
  if (!range) return;
  const on = draft !== null || loopOn;
  const x0 = xOf(win, Math.min(range.from, range.to));
  const x1 = xOf(win, Math.max(range.from, range.to));
  fillAlpha(ctx, c.loop, on ? 0.16 : 0.06, x0, 0, x1 - x0, height);
  const dash = on ? [] : [5, 4];
  line(ctx, c.loop, on ? 0.9 : 0.5, x0, 0, x0, height, dash);
  line(ctx, c.loop, on ? 0.9 : 0.5, x1, 0, x1, height, dash);
}

function drawNotes(ctx: CanvasRenderingContext2D, { model, win, now, colors: c }: RollFrame, layout: RollLayout): void {
  const end = timeOf(win, win.left + win.width);
  for (let i = firstVisible(model.notes, model.longest, win.start); i < model.notes.length; i++) {
    const n = model.notes[i];
    if (n.t0 > end) break;
    if (n.t1 < win.start) continue;
    const { x, y, w, h } = noteBox(n, layout);
    const active = n.t0 <= now && now < n.t1;
    ctx.globalAlpha = active ? 1 : 0.8;
    ctx.fillStyle = noteColor(n, c);
    ctx.fillRect(x, y, w, h);
    if (active) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = c.now;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - 1, w + 2, h + 2);
    }
  }
  ctx.globalAlpha = 1;
}

function noteColor(n: RollNote, c: RollColors): string {
  if (n.missing) return c.missing;
  if (n.hand === 'L') return c.handLeft;
  if (n.hand === 'R') return c.handRight;
  return c.note;
}

export function fillAlpha(ctx: CanvasRenderingContext2D, color: string, alpha: number, x: number, y: number, w: number, h: number): void {
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
  ctx.globalAlpha = 1;
}

export function line(
  ctx: CanvasRenderingContext2D,
  color: string,
  alpha: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  dash: number[] = [],
): void {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}
