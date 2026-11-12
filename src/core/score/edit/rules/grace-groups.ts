import { Fraction } from '../../model/fraction';
import type { Note } from '../../model/score';

/**
 * Grace groups (O10): grace notes share `grace.group` and sound before the main note at their `start`; `index` 0
 * sounds first, chord graces share an index. Timeline takes a group's size as max index + 1, so after an edit the
 * groups it touched are renumbered to 0..k−1 (order kept).
 */
export function renumberGroups(notes: Note[], groups: ReadonlySet<string>): Note[] {
  if (!groups.size) return notes;
  const used = new Map<string, Set<number>>();
  for (const n of notes) {
    if (n.grace && groups.has(n.grace.group)) {
      const set = used.get(n.grace.group) ?? new Set<number>();
      set.add(n.grace.index);
      used.set(n.grace.group, set);
    }
  }
  const remap = new Map(
    [...used].map(([g, set]) => [g, new Map([...set].sort((a, b) => a - b).map((v, i) => [v, i]))]),
  );
  return notes.map((n) => {
    const to = n.grace ? remap.get(n.grace.group)?.get(n.grace.index) : undefined;
    return n.grace && to !== undefined && to !== n.grace.index ? { ...n, grace: { ...n.grace, index: to } } : n;
  });
}

/** Group ids not used yet: imported groups are g1, g2, …; new ones continue the numbering. */
export function groupIds(notes: readonly Note[]): () => string {
  let max = 0;
  for (const n of notes) {
    const m = n.grace ? /^g(\d+)$/.exec(n.grace.group) : null;
    if (m) max = Math.max(max, Number(m[1]));
  }
  return () => `g${++max}`;
}

/**
 * Notes → grace notes of the next main note («G»). The main note of each converted note is the first non-grace
 * note of the same part, not being converted, starting at or after it; the grace takes its start and duration 0.
 * Converted notes join a group already sitting on that main note (placed before its members) or start a new one;
 * notes that started together share an index (a chord grace). No main note → the note becomes a grace in place.
 */
export function makeGraces(notes: readonly Note[], ids: ReadonlySet<string>): Note[] {
  const converting = notes.filter((n) => ids.has(n.id) && !n.grace);
  if (!converting.length) return [...notes];
  const nextGroup = groupIds(notes);

  const mainStart = (n: Note): Fraction => {
    let best: Fraction | null = null;
    for (const m of notes) {
      if (m.partId !== n.partId || m.grace || ids.has(m.id) || Fraction.cmp(m.start, n.start) < 0) continue;
      if (!best || Fraction.cmp(m.start, best) < 0) best = m.start;
    }
    return best ?? n.start;
  };

  const byMain = new Map<string, { at: Fraction; partId: string; notes: Note[] }>();
  for (const n of converting) {
    const at = mainStart(n);
    const key = `${n.partId}|${Fraction.toString(at)}`;
    const entry = byMain.get(key) ?? { at, partId: n.partId, notes: [] };
    entry.notes.push(n);
    byMain.set(key, entry);
  }

  const changed = new Map<string, Note>();
  const shiftExisting = new Map<string, number>();
  for (const { at, partId, notes: group } of byMain.values()) {
    const existing = notes.find((m) => m.grace && m.partId === partId && !ids.has(m.id) && Fraction.eq(m.start, at))
      ?.grace?.group;
    const id = existing ?? nextGroup();
    const starts = uniqueSorted(group.map((n) => n.start));
    for (const n of group) {
      const { tuplet: _tuplet, ...rest } = n;
      const index = starts.findIndex((s) => Fraction.eq(s, n.start));
      changed.set(n.id, { ...rest, start: at, duration: Fraction.ZERO, grace: { group: id, index } });
    }
    if (existing) shiftExisting.set(existing, starts.length);
  }

  return notes.map((n) => {
    const c = changed.get(n.id);
    if (c) return c;
    const shift = n.grace && !ids.has(n.id) ? shiftExisting.get(n.grace.group) : undefined;
    return n.grace && shift ? { ...n, grace: { ...n.grace, index: n.grace.index + shift } } : n;
  });
}

function uniqueSorted(times: Fraction[]): Fraction[] {
  const out: Fraction[] = [];
  for (const t of [...times].sort(Fraction.cmp)) if (!out.length || !Fraction.eq(out[out.length - 1], t)) out.push(t);
  return out;
}
