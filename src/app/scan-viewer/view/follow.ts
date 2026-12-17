/**
 * Follow-playback scrolling of the scan panel (pure). Unlike `revealScroll` (one-off reveal, centred, both axes), this
 * moves only the axis the box left, and puts the box where the eye keeps reading: ⅓ down, ¼ from the left.
 */
import type { ScreenBox, Viewport } from './zoom';

export const PAUSE_MS = 3000;

export function unionBox(boxes: ScreenBox[]): ScreenBox {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const right = Math.max(...boxes.map((b) => b.x + b.w));
  const bottom = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: right - x, h: bottom - y };
}

/** New scroll position for the axes the box left (inside the `margin`); null if it is inside on both. */
export function followScroll(box: ScreenBox, view: Viewport, margin = 24): { top?: number; left?: number } | null {
  const out: { top?: number; left?: number } = {};
  if (box.y < view.top + margin || box.y + box.h > view.top + view.height - margin) {
    out.top = Math.max(0, Math.round(box.h > view.height - 2 * margin ? box.y - margin : box.y + box.h / 2 - view.height / 3));
  }
  if (box.x < view.left + margin || box.x + box.w > view.left + view.width - margin) {
    out.left = Math.max(0, Math.round(box.x - view.width / 4));
  }
  return out.top === undefined && out.left === undefined ? null : out;
}

/** Following rests for `PAUSE_MS` after the user scrolls by hand. */
export class FollowPause {
  private last = -Infinity;

  touch(nowMs: number): void {
    this.last = nowMs;
  }

  paused(nowMs: number): boolean {
    return nowMs - this.last < PAUSE_MS;
  }
}
