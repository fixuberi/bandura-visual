/**
 * core/timeline — when to pluck which string.
 *
 * buildTimeline(score, instrument) is the only bridge from musical time (Score: quarters, notes) to
 * playback time (Timeline: seconds at 100 % tempo, strings). Steps, in order:
 *
 *   1. Split by part role: bandura notes → strings (2–5); voice notes → `melody` (7), never strings or `missing`.
 *   2. Note → string: `stringOverride` if set, else `instrument.mapPitch(written MIDI)`; none → `missing`.
 *   3. Seconds = quarters × 60 / tempoBpm. Main notes sound on the beat for their full duration.
 *   4. Grace notes: rules/grace-timing.ts (O10) — before their main note, spaced by Δ, clamped at 0.
 *   5. Same string: rules/same-string.ts (O9) — merge equal (string, tOn), cut the previous ringing event.
 *   6. systemTimes from Score systems; hand copied from each note.
 *   7. Melody (F16): the same seconds; pitchMidi as written (playback sounds it in the instrument tuning,
 *      playback/schedule/window.ts voiceHz). Voice grace notes use the same rule as
 *      step 4 against the voice's own onsets. Overlaps are kept (the sopilka is polyphonic).
 *   duration = the latest of systems' end, string tOff and melody tOff.
 *
 * musical-time.ts — the way back (editing, M3a): playback second ↔ system + exact grid point in quarters, same rule as step 3.
 */
import { Fraction, type Note, type Score } from '../score';
import type { Instrument, StringDef } from '../instrument';
import type { MelodyEvent, StringEvent, Timeline } from './model';
import { graceTimes } from './rules/grace-timing';
import { resolveSameString } from './rules/same-string';

export type { MelodyEvent, StringEvent, Timeline } from './model';
export { quartersAt, secondsAt, snapSeconds, systemAtSeconds, type SnapOptions } from './musical-time';

export function buildTimeline(score: Score, instrument: Instrument): Timeline {
  const secPerQuarter = 60 / score.tempoBpm;
  const sec = (f: Fraction) => Fraction.toNumber(f) * secPerQuarter;
  const bandura = new Set(score.parts.filter((p) => p.role === 'bandura').map((p) => p.id));
  const voice = new Set(score.parts.filter((p) => p.role === 'voice').map((p) => p.id));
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
  const groupSize = new Map<string, number>();
  for (const n of score.notes) {
    if (n.grace) groupSize.set(n.grace.group, Math.max(groupSize.get(n.grace.group) ?? 0, n.grace.index + 1));
  }
  const graceTimer = (onsets: number[]) => {
    const mainOnsets = [...new Set(onsets)].sort((a, b) => a - b);
    return (note: Note) => {
      const mainOn = sec(note.start);
      const previousOn = mainOnsets.filter((t) => t < mainOn - 1e-9).pop();
      return graceTimes(mainOn, note.grace!.index, groupSize.get(note.grace!.group)!, previousOn);
    };
  };
  const stringGrace = graceTimer(events.map((e) => e.tOn));
  for (const { note, string } of mapped) {
    if (!note.grace) continue;
    const { tOn, tOff } = stringGrace(note);
    events.push(event(note, string, tOn, tOff));
  }

  const order = new Map(instrument.strings.map((s) => [s.id, s.order]));
  events.sort((a, b) => a.tOn - b.tOn || order.get(a.stringId)! - order.get(b.stringId)!);
  const resolved = resolveSameString(events);

  const sung = score.notes.filter((n) => voice.has(n.partId));
  const voiceGrace = graceTimer(sung.filter((n) => !n.grace).map((n) => sec(n.start)));
  const melody: MelodyEvent[] = sung.map((n) => {
    const { tOn, tOff } = n.grace ? voiceGrace(n) : { tOn: sec(n.start), tOff: sec(Fraction.add(n.start, n.duration)) };
    return { noteId: n.id, pitchMidi: n.pitchMidi, tOn, tOff };
  });
  melody.sort((a, b) => a.tOn - b.tOn || a.pitchMidi - b.pitchMidi);

  const scoreEnd = score.systems.reduce((e, s) => Math.max(e, sec(s.end)), 0);
  const stringsEnd = resolved.reduce((d, e) => Math.max(d, e.tOff), scoreEnd);
  return {
    events: resolved,
    missing,
    melody,
    systemTimes: score.systems.map((s) => sec(s.start)),
    duration: melody.reduce((d, e) => Math.max(d, e.tOff), stringsEnd),
  };
}
