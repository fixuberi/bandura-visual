import type { StringEvent } from '../model';

/** Events closer than this are "the same moment" (float noise from grace arithmetic). */
const EPS = 1e-6;

/**
 * O9: one string can't be plucked twice at once or ring through its next pluck.
 * 1. Same (string, tOn) → one event (longest tOff; non-grace wins; first hand kept).
 * 2. A ringing event is cut at the next tOn on the same string.
 * Input must be sorted by tOn; output stays sorted.
 */
export function resolveSameString(events: StringEvent[]): StringEvent[] {
  const out: StringEvent[] = [];
  const last = new Map<string, StringEvent>();
  for (const e of events) {
    const prev = last.get(e.stringId);
    if (prev && Math.abs(prev.tOn - e.tOn) < EPS) {
      prev.tOff = Math.max(prev.tOff, e.tOff);
      prev.grace = prev.grace && e.grace;
      prev.hand ??= e.hand;
      continue;
    }
    if (prev && prev.tOff > e.tOn) prev.tOff = e.tOn;
    const copy = { ...e };
    out.push(copy);
    last.set(e.stringId, copy);
  }
  return out;
}
