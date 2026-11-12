/**
 * core/score/edit — how the user fixes a Score (M3a, D16). Every edit is one value (`ScoreEdit`, so the app can
 * keep, replay or log it) and `applyEdit` is a pure function Score → new Score: the input is never mutated,
 * untouched notes are shared, and an edit that changes nothing returns the SAME Score object (the app skips it).
 * Times are musical (Fraction quarters); seconds and pixels are the app's business (core/timeline musical-time.ts
 * maps them). Strings come from the Instrument: a note "is on" string `stringOverride`, else `mapPitch(pitch)`,
 * else on no string — the «поза строєм» row, counted as string order 0.
 *
 *   applyEdit(score, edit, instrument)
 *     add       a bandura note on a string: pitch = the string's written note, spelling from it (model/spelling.ts),
 *               staff from pitch, voice = the staff's usual one, id n<k+1> (rules/note-values.ts)
 *     delete    notes go; grace groups they leave are renumbered (rules/grace-groups.ts)
 *     move      `by` quarters and/or `strings` steps up (+) / down (−):
 *               time — clamped for the whole selection so every note stays inside its own system
 *               (rules/system-bounds.ts clampShift); a partly moved grace group splits (moved graces get a new group);
 *               strings — clamped so no note leaves the instrument; a note without a string (order 0) moved up by k
 *               lands on string k, moved down stays; a note that changes string gets that string's written pitch,
 *               a new spelling and loses `stringOverride`
 *     duration  main notes only (graces keep 0); tuplet mark follows the value (rules/note-values.ts tupletFor)
 *     hand      'L' | 'R' | null (no hand)
 *     grace     toggle: all selected are graces → normal notes of `duration` in place; else the non-graces become
 *               graces of their next main note (rules/grace-groups.ts makeGraces)
 *     string    `stringOverride` set (manual string for a note without one) / cleared (null)
 *   repairs of Audiveris rhythm (M3b, repair/), each system by itself, growing it when needed (rules/system-bounds.ts
 *   retimeInSystem) — they return their Score directly:
 *     shift-rest  «Зсунути далі»: from the earliest selected note of each staff on, that staff moves by `by`; the note
 *                 ending there absorbs it (repair/shift-rest.ts)
 *     align       «Вирівняти з іншим станом»: the target staff re-timed to the reference staff by notehead x (scanBox);
 *                 the systems of the selected notes or 'all'; reference 'auto' = the staff that fills the system
 *                 (repair/align-staves.ts)
 *   then: systems grow to fit edited notes that now end past them, later notes shift (rules/system-bounds.ts
 *   growSystems: a system is as long as its longest staff); notes re-sorted in Score order.
 *
 * The voice part is not edited here in M3a (the app only offers bandura notes); nothing below depends on that.
 */
import type { Instrument, StringDef } from '../../instrument';
import { Fraction } from '../model/fraction';
import type { Hand, Note, Part, Score } from '../model/score';
import { spell } from '../model/spelling';
import { groupIds, makeGraces, renumberGroups } from './rules/grace-groups';
import { nextNoteId, staffFor, tupletFor, voiceFor } from './rules/note-values';
import { clampShift, growSystems, systemAt } from './rules/system-bounds';
import { alignStaves, type AlignReference } from './repair/align-staves';
import { shiftRest } from './repair/shift-rest';

export { nextNoteId } from './rules/note-values';
export { systemAt } from './rules/system-bounds';
export { ALIGN_TOLERANCE, referenceStaff, type AlignReference } from './repair/align-staves';

export type ScoreEdit =
  | { kind: 'add'; stringId: string; start: Fraction; duration: Fraction; hand?: Hand; /** default: next free */ id?: string }
  | { kind: 'delete'; ids: readonly string[] }
  | { kind: 'move'; ids: readonly string[]; by: Fraction; strings: number }
  | { kind: 'duration'; ids: readonly string[]; duration: Fraction }
  | { kind: 'hand'; ids: readonly string[]; hand: Hand | null }
  | { kind: 'grace'; ids: readonly string[]; /** length of graces turned back into notes */ duration: Fraction }
  | { kind: 'string'; ids: readonly string[]; stringId: string | null }
  | { kind: 'shift-rest'; ids: readonly string[]; by: Fraction }
  | { kind: 'align'; ids: readonly string[] | 'all'; reference: AlignReference };

/** The edit as it will actually apply: the move's shift and string steps after clamping (for previews). */
export function clampMove(score: Score, instrument: Instrument, ids: readonly string[], by: Fraction, strings: number) {
  const notes = pick(score, ids);
  return { by: clampShift(score, notes, by), strings: clampStrings(notes, instrument, strings) };
}

/** String order a note sounds on (1…N), 0 = no string («поза строєм»). */
export function stringOrderOf(note: Note, instrument: Instrument): number {
  const s = note.stringOverride ? instrument.strings.find((x) => x.id === note.stringOverride) : instrument.mapPitch(note.pitchMidi);
  return s?.order ?? 0;
}

export function applyEdit(score: Score, edit: ScoreEdit, instrument: Instrument): Score {
  const before = new Map(score.notes.map((n) => [n.id, n]));
  let parts = score.parts;
  let notes: Note[];
  let touched = new Set<string>();

  switch (edit.kind) {
    case 'add': {
      const string = stringById(instrument, edit.stringId);
      const duration = edit.duration;
      if (!string || duration.n <= 0) return score;
      let part = score.parts.find((p) => p.role === 'bandura');
      if (!part) {
        part = { id: 'P-bandura', role: 'bandura' } satisfies Part;
        parts = [...score.parts, part];
      }
      const staff = staffFor(string.writtenMidi);
      const id = edit.id ?? nextNoteId(score.notes);
      const tuplet = tupletFor(duration);
      const note: Note = {
        id,
        partId: part.id,
        staff,
        voice: voiceFor(score.notes, part.id, staff),
        pitchMidi: string.writtenMidi,
        spelling: spell(string.writtenMidi),
        start: edit.start,
        duration,
        ...(tuplet ? { tuplet } : {}),
        ...(edit.hand ? { hand: edit.hand } : {}),
      };
      notes = [...score.notes, note];
      touched = new Set([id]);
      break;
    }

    case 'delete': {
      const ids = new Set(edit.ids);
      const gone = score.notes.filter((n) => ids.has(n.id));
      if (!gone.length) return score;
      notes = renumberGroups(
        score.notes.filter((n) => !ids.has(n.id)),
        graceGroupsOf(gone),
      );
      break;
    }

    case 'move': {
      const { by, strings } = clampMove(score, instrument, edit.ids, edit.by, edit.strings);
      if (by.n === 0 && strings === 0) return score;
      const ids = new Set(edit.ids);
      const moved = score.notes.filter((n) => ids.has(n.id));
      // A grace group moves as a whole or splits: moved members of a partly moved group get a new group.
      const split = new Map<string, string>();
      if (by.n !== 0) {
        const nextGroup = groupIds(score.notes);
        for (const g of graceGroupsOf(moved)) {
          if (score.notes.some((n) => n.grace?.group === g && !ids.has(n.id))) split.set(g, nextGroup());
        }
      }
      notes = score.notes.map((n) => {
        if (!ids.has(n.id)) return n;
        let next: Note = by.n === 0 ? n : { ...n, start: Fraction.add(n.start, by) };
        if (next.grace && split.has(next.grace.group)) next = { ...next, grace: { ...next.grace, group: split.get(next.grace.group)! } };
        const from = stringOrderOf(n, instrument);
        if (strings !== 0 && !(from === 0 && strings < 0)) {
          const target = instrument.strings.find((s) => s.order === from + strings);
          if (target) next = onString(next, target);
        }
        touched.add(n.id);
        return next;
      });
      notes = renumberGroups(notes, new Set([...split.keys(), ...split.values()]));
      break;
    }

    case 'duration': {
      if (edit.duration.n <= 0) return score;
      const ids = new Set(edit.ids);
      notes = score.notes.map((n) => {
        if (!ids.has(n.id) || n.grace || Fraction.eq(n.duration, edit.duration)) return n;
        touched.add(n.id);
        const { tuplet: _old, ...rest } = n;
        const tuplet = tupletFor(edit.duration, n.tuplet);
        return { ...rest, duration: edit.duration, ...(tuplet ? { tuplet } : {}) };
      });
      break;
    }

    case 'hand': {
      const ids = new Set(edit.ids);
      notes = score.notes.map((n) => {
        if (!ids.has(n.id) || (n.hand ?? null) === edit.hand) return n;
        touched.add(n.id);
        const { hand: _old, ...rest } = n;
        return edit.hand ? { ...rest, hand: edit.hand } : rest;
      });
      break;
    }

    case 'grace': {
      const ids = new Set(edit.ids);
      const selected = score.notes.filter((n) => ids.has(n.id));
      if (!selected.length) return score;
      if (selected.every((n) => n.grace)) {
        if (edit.duration.n <= 0) return score;
        const tuplet = tupletFor(edit.duration);
        notes = score.notes.map((n) => {
          if (!ids.has(n.id)) return n;
          const { grace: _g, tuplet: _t, ...rest } = n;
          return { ...rest, duration: edit.duration, ...(tuplet ? { tuplet } : {}) };
        });
        notes = renumberGroups(notes, graceGroupsOf(selected));
      } else {
        notes = makeGraces(score.notes, ids);
      }
      touched = ids;
      break;
    }

    case 'string': {
      if (edit.stringId !== null && !stringById(instrument, edit.stringId)) return score;
      const ids = new Set(edit.ids);
      notes = score.notes.map((n) => {
        if (!ids.has(n.id) || (n.stringOverride ?? null) === edit.stringId) return n;
        touched.add(n.id);
        const { stringOverride: _old, ...rest } = n;
        return edit.stringId ? { ...rest, stringOverride: edit.stringId } : rest;
      });
      break;
    }

    case 'shift-rest':
      return sorted(shiftRest(score, edit.ids, edit.by), score);

    case 'align': {
      let out = score;
      for (const [part, system] of alignTargets(score, edit.ids)) out = alignStaves(out, system, part, edit.reference) ?? out;
      return sorted(out === score ? null : out, score);
    }
  }

  if (notes.length === score.notes.length && notes.every((n, i) => n === score.notes[i])) return score;
  const grown = growSystems(before, { ...score, parts, notes }, touched);
  return { ...grown, notes: sortNotes(grown.notes, grown.parts) };
}

/** (bandura part, system index) pairs to align, later systems first (growing one shifts those after it). */
function alignTargets(score: Score, ids: readonly string[] | 'all'): [string, number][] {
  const bandura = new Set(score.parts.filter((p) => p.role === 'bandura').map((p) => p.id));
  const pairs = new Map<string, [string, number]>();
  const add = (part: string, system: number) => bandura.has(part) && pairs.set(`${part}|${system}`, [part, system]);
  if (ids === 'all') for (const p of bandura) score.systems.forEach((_, i) => add(p, i));
  else {
    const set = new Set(ids);
    for (const n of score.notes) if (set.has(n.id)) add(n.partId, score.systems.indexOf(systemAt(score.systems, n.start)));
  }
  return [...pairs.values()].sort((a, b) => b[1] - a[1]);
}

/** A repair's result in Score order; null = nothing changed (the same Score comes back). */
function sorted(out: Score | null, score: Score): Score {
  return out ? { ...out, notes: sortNotes(out.notes, out.parts) } : score;
}

/** The note on another string: that string's written pitch and spelling; a manual string no longer applies. */
function onString(n: Note, s: StringDef): Note {
  const { stringOverride: _old, ...rest } = n;
  return { ...rest, pitchMidi: s.writtenMidi, spelling: spell(s.writtenMidi) };
}

function clampStrings(notes: readonly Note[], instrument: Instrument, delta: number): number {
  if (delta === 0 || !notes.length) return 0;
  const orders = notes.map((n) => stringOrderOf(n, instrument));
  const top = Math.max(...instrument.strings.map((s) => s.order));
  if (delta > 0) return Math.max(0, Math.min(delta, top - Math.max(...orders)));
  const onStrings = orders.filter((o) => o > 0);
  return onStrings.length ? Math.min(0, Math.max(delta, 1 - Math.min(...onStrings))) : 0;
}

function pick(score: Score, ids: readonly string[]): Note[] {
  const set = new Set(ids);
  return score.notes.filter((n) => set.has(n.id));
}

function stringById(instrument: Instrument, id: string): StringDef | undefined {
  return instrument.strings.find((s) => s.id === id);
}

function graceGroupsOf(notes: readonly Note[]): Set<string> {
  return new Set(notes.flatMap((n) => (n.grace ? [n.grace.group] : [])));
}

/** Score order (as import builds it): start, part, graces before the main note by index, staff, pitch. */
function sortNotes(notes: Note[], parts: readonly Part[]): Note[] {
  const partIndex = new Map(parts.map((p, i) => [p.id, i]));
  return [...notes].sort(
    (a, b) =>
      Fraction.cmp(a.start, b.start) ||
      (partIndex.get(a.partId) ?? 0) - (partIndex.get(b.partId) ?? 0) ||
      Number(!a.grace) - Number(!b.grace) ||
      (a.grace?.index ?? 0) - (b.grace?.index ?? 0) ||
      Number(a.staff === 'bass') - Number(b.staff === 'bass') ||
      a.pitchMidi - b.pitchMidi,
  );
}

