import { pitchSlot, pitchY } from '../model/voice-lane';
import { firstVisible, timeOf, xOf } from '../view/time-window';
import type { RollFrame } from './draw-roll';

/** Voice lane notes (F16), inside the roll's clip so it shares window, playhead and loop with the rows. Dim when voice is off. */
export function drawVoiceLane(ctx: CanvasRenderingContext2D, f: RollFrame, top: number, h: number): void {
  const lane = f.model.voice;
  if (!lane) return;
  const { win, now, colors: c } = f;
  const dim = f.voiceOn ? 1 : 0.3;
  const barH = Math.min(8, Math.max(3, pitchSlot(lane, h) * 0.8));
  const end = timeOf(win, win.left + win.width);
  for (let i = firstVisible(lane.notes, lane.longest, win.start); i < lane.notes.length; i++) {
    const n = lane.notes[i];
    if (n.t0 > end) break;
    if (n.t1 < win.start) continue;
    const x = xOf(win, n.t0);
    const w = Math.max(3, xOf(win, n.t1) - x - 1);
    const y = pitchY(lane, n.pitchMidi, top, h) - barH / 2;
    const active = n.t0 <= now && now < n.t1;
    ctx.globalAlpha = (active ? 1 : 0.75) * dim;
    ctx.fillStyle = c.voice;
    ctx.fillRect(x, y, w, barH);
    if (active) {
      ctx.strokeStyle = c.voice;
      ctx.lineWidth = 2;
      ctx.strokeRect(x - 1, y - 1, w + 2, barH + 2);
    }
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = c.ink;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(win.left, top + h - 0.5);
  ctx.lineTo(win.left + win.width, top + h - 0.5);
  ctx.stroke();
  ctx.globalAlpha = 1;
}
