import { Fraction } from '../../model/fraction';
import type { Note, Score } from '../../model/score';
import { tupletFor } from '../rules/note-values';
import { retimeInSystem, systemAt, type Retime } from '../rules/system-bounds';

const end = (n: Note) => Fraction.add(n.start, n.duration);

/**
 * «Зсунути далі» (M3b): Audiveris lost or invented a duration on one staff, so everything after it on that staff is
 * early / late against the other staff. For each (part, staff, system) of the selection, from its earliest selected
 * note on:
 *   - every note of that staff in that system starting there or later (graces too) moves by `by`;
 *   - the notes just before it (main notes ending exactly at the anchor) absorb the change: their duration grows /
 *     shrinks by `by` — the missing or extra duration is put back where it was lost;
 *   - the system grows when the moved notes stick out past its end (D18), and never shrinks.
 * Refused (null) when it would start before the system or leave a note before it with no length.
 */
export function shiftRest(score: Score, ids: readonly string[], by: Fraction): Score | null {
  if (by.n === 0) return null;
  const selected = new Set(ids);
  const anchors = new Map<string, { part: string; staff: Note['staff']; system: number; at: Fraction }>();
  for (const n of score.notes) {
    if (!selected.has(n.id)) continue;
    const system = score.systems.indexOf(systemAt(score.systems, n.start));
    const key = `${n.partId}|${n.staff}|${system}`;
    const a = anchors.get(key);
    if (!a || Fraction.cmp(n.start, a.at) < 0) anchors.set(key, { part: n.partId, staff: n.staff, system, at: n.start });
  }
  if (!anchors.size) return null;

  // Later systems first: growing one shifts the ones after it, not the ones before.
  let out = score;
  for (const a of [...anchors.values()].sort((x, y) => y.system - x.system)) {
    const sys = out.systems[a.system];
    if (Fraction.cmp(Fraction.add(a.at, by), sys.start) < 0) return null;
    const retime = new Map<string, { start: Fraction; duration: Fraction }>();
    for (const n of out.notes) {
      if (n.partId !== a.part || n.staff !== a.staff || Fraction.cmp(n.start, sys.start) < 0 || Fraction.cmp(n.start, sys.end) >= 0) continue;
      if (Fraction.cmp(n.start, a.at) >= 0) retime.set(n.id, { start: Fraction.add(n.start, by), duration: n.duration });
      else if (!n.grace && Fraction.eq(end(n), a.at)) {
        const duration = Fraction.add(n.duration, by);
        if (duration.n <= 0) return null;
        retime.set(n.id, { start: n.start, duration });
      }
    }
    out = retimeInSystem(out, a.system, retime as Retime, tupletFor);
  }
  return out;
}
