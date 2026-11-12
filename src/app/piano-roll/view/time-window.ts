/** Which stretch of time the roll shows, and where: composition seconds ↔ canvas x (CSS px). */
export interface TimeWindow {
  /** Seconds at the left edge of the plot. */
  start: number;
  pxPerSec: number;
  /** Plot area in CSS px (right of the row labels). */
  left: number;
  width: number;
}

/** Where the playhead sits when the view scrolls with it. */
const PLAYHEAD_AT = 0.2;

/** Window that follows `now`: playhead at 20 % of the width, never before 0, never far past the end. */
export function followWindow(now: number, duration: number, left: number, width: number, pxPerSec: number): TimeWindow {
  const span = width / pxPerSec;
  const maxStart = Math.max(0, duration + 0.5 - span);
  return { start: Math.min(maxStart, Math.max(0, now - span * PLAYHEAD_AT)), pxPerSec, left, width };
}

export function xOf(w: TimeWindow, t: number): number {
  return w.left + (t - w.start) * w.pxPerSec;
}

export function timeOf(w: TimeWindow, x: number): number {
  return w.start + (x - w.left) / w.pxPerSec;
}

/** Ruler step: the smallest «round» number of seconds that leaves ≥ 60 px between ticks. */
export function tickStep(pxPerSec: number): number {
  return [0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120].find((s) => s * pxPerSec >= 60) ?? 300;
}

/** Index of the first item that can still be visible from `start`; items sorted by t0, `longest` = longest t1 - t0. */
export function firstVisible(items: readonly { t0: number }[], longest: number, start: number): number {
  const t = start - longest;
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (items[mid].t0 < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
