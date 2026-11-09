/**
 * core/timeline — when to pluck which string.
 *
 * buildTimeline(score, instrument) is the only bridge from musical time (Score: quarters, notes) to
 * playback time (Timeline: seconds at 100 % tempo, strings). Steps, in order:
 *
 *   1. Keep bandura parts only — voice parts never reach the Timeline.
 *   2. Note → string: `stringOverride` if set, else `instrument.mapPitch(written MIDI)`; none → `missing`.
 *   3. Seconds = quarters × 60 / tempoBpm. Main notes sound on the beat for their full duration.
 *   4. Grace notes: rules/grace-timing.ts (O10) — before their main note, spaced by Δ, clamped at 0.
 *   5. Same string: rules/same-string.ts (O9) — merge equal (string, tOn), cut the previous ringing event.
 *   6. systemTimes from Score systems; hand copied from each note.
 */
import { Fraction, type Note, type Score } from '../score';
import type { Instrument, StringDef } from '../instrument';
import type { StringEvent, Timeline } from './model';
import { graceTimes } from './rules/grace-timing';
import { resolveSameString } from './rules/same-string';

export type { StringEvent, Timeline } from './model';

export function buildTimeline(score: Score, instrument: Instrument): Timeline {
  const secPerQuarter = 60 / score.tempoBpm;
  const sec = (f: Fraction) => Fraction.toNumber(f) * secPerQuarter;
  const bandura = new Set(score.parts.filter((p) => p.role === 'bandura').map((p) => p.id));
  const byId = new Map(instrument.strings.map((s) => [s.id, s]));

  const missing: Note[] = [];
  const mapped: { note: Note; string: StringDef }[] = [];
  for (const note of score.notes) {
    if (!bandura.has(note.partId)) continue;
    const string = note.stringOverride ? byId.get(note.stringOverride) : instrument.mapPitch(note.pitchMidi);
    if (string) mapped.push({ note, string });
    else missing.push(note);
  }

  const events: StringEvent[] = [];
  const event = (note: Note, string: StringDef, tOn: number, tOff: number): StringEvent => ({
    stringId: string.id,
    noteId: note.id,
    tOn,
    tOff,
    ...(note.hand ? { hand: note.hand } : {}),
    grace: !!note.grace,
  });

  for (const { note, string } of mapped) {
    if (!note.grace) events.push(event(note, string, sec(note.start), sec(Fraction.add(note.start, note.duration))));
  }

  // Grace groups: n = number of grace positions in the group (chord graces share one).
  const mainOnsets = [...new Set(events.map((e) => e.tOn))].sort((a, b) => a - b);
  const groupSize = new Map<string, number>();
  for (const n of score.notes) {
    if (n.grace) groupSize.set(n.grace.group, Math.max(groupSize.get(n.grace.group) ?? 0, n.grace.index + 1));
  }
  for (const { note, string } of mapped) {
    if (!note.grace) continue;
    const mainOn = sec(note.start);
    const previousOn = mainOnsets.filter((t) => t < mainOn - 1e-9).pop();
    const { tOn, tOff } = graceTimes(mainOn, note.grace.index, groupSize.get(note.grace.group)!, previousOn);
    events.push(event(note, string, tOn, tOff));
  }

  const order = new Map(instrument.strings.map((s) => [s.id, s.order]));
  events.sort((a, b) => a.tOn - b.tOn || order.get(a.stringId)! - order.get(b.stringId)!);
  const resolved = resolveSameString(events);

  const scoreEnd = score.systems.reduce((e, s) => Math.max(e, sec(s.end)), 0);
  return {
    events: resolved,
    missing,
    systemTimes: score.systems.map((s) => sec(s.start)),
    duration: resolved.reduce((d, e) => Math.max(d, e.tOff), scoreEnd),
  };
}
