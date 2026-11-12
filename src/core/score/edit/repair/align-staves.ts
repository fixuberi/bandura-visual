import { Fraction } from '../../model/fraction';
import type { Note, Score, Staff } from '../../model/score';
import { tupletFor } from '../rules/note-values';
import { retimeInSystem, type Retime } from '../rules/system-bounds';

/** Which staff keeps its rhythm; 'auto' = see `referenceStaff`. */
export type AlignReference = 'auto' | Staff;

/** Two noteheads count as one column when their centres are closer than this share of a head width. */
export const ALIGN_TOLERANCE = 0.6;

const end = (n: Note) => Fraction.add(n.start, n.duration);
const centre = (n: Note) => n.scanBox!.bbox[0] + n.scanBox!.bbox[2] / 2;

/**
 * «Вирівняти з іншим станом» (M3b): the scan knows what Audiveris' rhythm lost — noteheads printed one above the other
 * sound together. For one part in one system: the reference staff keeps its times; the other (target) staff is
 * re-timed so that its onsets x-aligned with a reference onset (head centres closer than ALIGN_TOLERANCE × head
 * width) start with it. Only notes with `scanBox` can anchor.
 *
 *   anchors   target onsets (chords) left to right, each to the nearest reference onset within tolerance; an anchor
 *             must be later than the previous one in both staves, else it is dropped
 *   between   notes keep their durations and move with the anchor before them; a note ending exactly at the next
 *             anchor stretches / shrinks to it (the lost duration lands there). If the shifted notes would reach the
 *             next anchor, that stretch is scaled instead (start and end mapped linearly between the two anchors)
 *   before    the first anchor's shift (scaled from the system start if that would leave the system)
 *   after     the last anchor's shift; the system grows if notes now end past it (D18)
 *   graces    keep their main note's start (same mapping)
 * Returns null when nothing changes (no boxes, no anchors, already aligned).
 */
export function alignStaves(score: Score, systemIndex: number, partId: string, reference: AlignReference): Score | null {
  const sys = score.systems[systemIndex];
  if (!sys) return null;
  const inSystem = score.notes.filter(
    (n) => n.partId === partId && Fraction.cmp(n.start, sys.start) >= 0 && Fraction.cmp(n.start, sys.end) < 0,
  );
  const ref = reference === 'auto' ? referenceStaff(score, systemIndex, partId) : reference;
  const target = inSystem.filter((n) => n.staff !== ref);
  const anchors = findAnchors(
    columns(inSystem.filter((n) => n.staff === ref)),
    columns(target),
    headWidth(inSystem),
  );
  if (!anchors.length) return null;

  const map = timeMap(anchors, sys.start, target);
  const retime = new Map<string, { start: Fraction; duration: Fraction }>();
  for (const n of target) {
    const start = map.start(n.start);
    const stretched = Fraction.sub(map.end(n), start);
    retime.set(n.id, { start, duration: n.grace || stretched.n <= 0 ? n.duration : stretched });
  }
  const out = retimeInSystem(score, systemIndex, retime as Retime, tupletFor);
  return out.notes.every((n, i) => n === score.notes[i]) ? null : out;
}

/**
 * Default reference (documented rule): the staff whose last note ends at the system end — its durations add up to
 * the system length, so it is the one Audiveris counted consistently. Both or neither: the one ending later; a tie:
 * the treble staff (more notes, more anchors).
 */
export function referenceStaff(score: Score, systemIndex: number, partId: string): Staff {
  const sys = score.systems[systemIndex];
  const last = (staff: Staff) =>
    score.notes
      .filter((n) => n.partId === partId && n.staff === staff && !n.grace)
      .filter((n) => Fraction.cmp(n.start, sys.start) >= 0 && Fraction.cmp(n.start, sys.end) < 0)
      .reduce((e, n) => Fraction.max(e, end(n)), sys.start);
  const t = last('treble');
  const b = last('bass');
  const full = (e: Fraction) => Fraction.cmp(e, sys.end) >= 0;
  if (full(t) !== full(b)) return full(t) ? 'treble' : 'bass';
  return Fraction.cmp(b, t) > 0 ? 'bass' : 'treble';
}

interface Column {
  start: Fraction;
  /** Head centres of the boxed notes of this onset. */
  xs: number[];
}

/** Onsets of main notes (graces follow their note) that have at least one box, in time order. */
function columns(notes: readonly Note[]): Column[] {
  const by = new Map<string, Column>();
  for (const n of notes) {
    if (n.grace || !n.scanBox) continue;
    const k = Fraction.toString(n.start);
    const c = by.get(k) ?? { start: n.start, xs: [] };
    c.xs.push(centre(n));
    by.set(k, c);
  }
  return [...by.values()].sort((a, b) => Fraction.cmp(a.start, b.start));
}

function headWidth(notes: readonly Note[]): number {
  const ws = notes.flatMap((n) => (n.scanBox ? [n.scanBox.bbox[2]] : [])).sort((a, b) => a - b);
  return ws.length ? ws[Math.floor(ws.length / 2)] : 0;
}

interface Anchor {
  from: Fraction;
  to: Fraction;
}

function findAnchors(ref: Column[], target: Column[], width: number): Anchor[] {
  const tol = ALIGN_TOLERANCE * width;
  const gap = (a: Column, b: Column) => Math.min(...a.xs.flatMap((x) => b.xs.map((y) => Math.abs(x - y))));
  const left = (c: Column) => Math.min(...c.xs);
  const out: Anchor[] = [];
  for (const t of [...target].sort((a, b) => left(a) - left(b))) {
    let best: Column | null = null;
    for (const r of ref) if (gap(t, r) <= tol && (!best || gap(t, r) < gap(t, best))) best = r;
    if (!best) continue;
    const prev = out[out.length - 1];
    if (prev && (Fraction.cmp(t.start, prev.from) <= 0 || Fraction.cmp(best.start, prev.to) <= 0)) continue;
    out.push({ from: t.start, to: best.start });
  }
  return out;
}

/** Old → new time of the target staff, piecewise between anchors (see alignStaves). */
function timeMap(anchors: Anchor[], sysStart: Fraction, target: readonly Note[]) {
  // Segment k covers old times [bounds[k], bounds[k+1]); segment 0 is before the first anchor.
  const from = [sysStart, ...anchors.map((a) => a.from)];
  const to = [sysStart, ...anchors.map((a) => a.to)];
  const segOf = (t: Fraction) => {
    let k = 0;
    while (k + 1 < from.length && Fraction.cmp(t, from[k + 1]) >= 0) k++;
    return k;
  };
  const scaleIn = (k: number, t: Fraction) => {
    const span = Fraction.sub(from[k + 1], from[k]);
    if (span.n === 0) return to[k];
    return Fraction.add(to[k], Fraction.mul(Fraction.sub(t, from[k]), Fraction.div(Fraction.sub(to[k + 1], to[k]), span)));
  };
  /** Segment k shifts (keeps durations) unless a shifted onset would reach the next anchor. Segment 0 shifts by the first anchor. */
  const shiftOf = (k: number) => (k === 0 ? Fraction.sub(to[1], from[1]) : Fraction.sub(to[k], from[k]));
  const scaled = from.map((_, k) => {
    if (k + 1 >= from.length) return false;
    const shift = shiftOf(k);
    return target.some((n) => {
      if (segOf(n.start) !== k || Fraction.eq(n.start, from[k])) return false;
      const s = Fraction.add(n.start, shift);
      return Fraction.cmp(s, to[k + 1]) >= 0 || Fraction.cmp(s, sysStart) < 0;
    });
  });
  const start = (t: Fraction) => {
    const k = segOf(t);
    if (k > 0 && Fraction.eq(t, from[k])) return to[k];
    return scaled[k] ? scaleIn(k, t) : Fraction.add(t, shiftOf(k));
  };
  return {
    start,
    end(n: Note): Fraction {
      const e = end(n);
      const k = segOf(n.start);
      // Ends inside the next segment boundary: exactly at an anchor → that anchor's new time.
      const at = from.findIndex((f, i) => i > 0 && Fraction.eq(f, e));
      if (at > 0) return to[at];
      if (scaled[k] && k + 1 < from.length && Fraction.cmp(e, from[k + 1]) <= 0) return scaleIn(k, e);
      return Fraction.add(start(n.start), n.duration);
    },
  };
}
