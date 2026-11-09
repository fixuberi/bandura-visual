/**
 * Audio time ↔ composition position.
 *
 * A Segment says: from context time `t0` on, the position starts at `p0` and moves at `rate` composition seconds
 * per audio second (the tempo factor; 0 = paused). A loop is active while `loopTo > loopFrom` and the segment
 * starts before `loopTo`: reaching `loopTo` wraps to `loopFrom`. Without a loop the position stops at `end`.
 *
 * Every play / pause / seek / tempo / loop change starts a new Segment at a context time slightly in the future;
 * the worklet and the main thread hold the same Segments, so both agree on where the piece is.
 */
export interface Segment {
  /** Context time (s) the segment starts at; -Infinity = "always" (a reset while not playing). */
  t0: number;
  /** Composition position (s at 100 % tempo) at t0. */
  p0: number;
  /** Tempo factor; 0 = not moving. */
  rate: number;
  loopFrom: number;
  /** loopTo <= loopFrom → no loop. */
  loopTo: number;
  /** Timeline duration; without a loop the position never passes it. */
  end: number;
}

/** Position at context time t (main thread; the worklet integrates the same rule block by block, schedule/). */
export function positionAt(s: Segment, t: number): number {
  if (s.rate === 0 || t <= s.t0) return s.p0;
  const u = s.rate * (t - s.t0);
  if (!(s.loopTo > s.loopFrom && s.p0 < s.loopTo)) return Math.min(s.p0 + u, Math.max(s.p0, s.end));
  const toWrap = s.loopTo - s.p0;
  if (u < toWrap) return s.p0 + u;
  return s.loopFrom + ((u - toWrap) % (s.loopTo - s.loopFrom));
}

/**
 * Main-thread history of Segments, so `positionAt(t)` also answers for times slightly in the past — `now()`
 * asks about currentTime − output latency, which is still inside the previous segment right after a change.
 * Allocation-free lookup; called every animation frame.
 */
export class TimeMap {
  private segments: Segment[] = [];
  private static readonly KEEP = 16;

  constructor(initial: Segment) {
    this.reset(initial);
  }

  /** Forget history: the position is `s` everywhere (used while not playing). */
  reset(s: Segment): void {
    this.segments = [s];
  }

  /** Add a segment; any segment starting at or after s.t0 never takes effect and is dropped. */
  push(s: Segment): void {
    const list = this.segments;
    while (list.length > 1 && list[list.length - 1].t0 >= s.t0) list.pop();
    if (list.length === 1 && list[0].t0 >= s.t0) list.pop();
    list.push(s);
    if (list.length > TimeMap.KEEP) list.shift();
  }

  /** The segment in effect at the latest time (what new changes continue from). */
  latest(): Segment {
    return this.segments[this.segments.length - 1];
  }

  positionAt(t: number): number {
    const list = this.segments;
    for (let i = list.length - 1; i > 0; i--) if (t >= list[i].t0) return positionAt(list[i], t);
    return positionAt(list[0], t);
  }
}
