/**
 * core/bandura-wizard — what the bandura wizard's table shows and what it stores (BV-14, story BV-33). Pure data in,
 * pure data out; the app's `BanduraWizard` service (app/bandura-wizard) keeps the state and the microphone.
 *
 *   WizardInput   what the user did: the stored bandura (recalibration) or null (new), the transposition T, notes set
 *                 by hand per string, and one take per string (`RowTake`: a `measureString` result + the T it was
 *                 recorded at). Nothing else is state: every row below is derived from it.
 *
 *   wizardTable(input) → rows, note problems, measured count, changes vs the stored bandura      (this file)
 *     note        hand-set (W8) › suggestion from the takes (`suggestNotes`, BV-13) › the expected note: the layout note
 *                 of «Моя бандура» (new) or the stored note (recalibration). In a recalibration at the stored T the
 *                 stored note stays: its take was searched ±150 cents around its reference, so a suggestion could only
 *                 flip it when the whole bandura drifts near ±50 cents.
 *     prior       where the next take of the row is searched (X1): an unchanged string of a recalibration → its
 *                 `referenceHz` ±150 cents (the one-take path); else ET(row note, T) ±600 cents (W13)
 *     referenceHz what the string will store (W3 new: ET + T + the takes' offset; W10 recalibration: kept for an
 *                 unchanged string, else ET + T + the bandura's existing offset, the circular median of its references)
 *     state       unrecorded · ok · no-pluck · two-plucks (W14, X2) · retune-warning: > 50 cents from its reference,
 *                 still counts (X4) · transposition-changed: T moved the row's prior > 600 cents since its take (X7);
 *                 does not count, and its Hz takes no part in the suggestions
 *     problems    `checkNotes` (unique, rising, in range); rows named in a problem are marked
 *
 *   wizardBandura(input, table, id, name)   save/bandura.ts — the def + its calibration (`calibrationFromStrings`)
 *   watchTake()                             take/watch.ts — when a live take ends (W14: 1.6 s after the pluck, 6 s cap)
 */
import { checkNotes, equalTemperedHz, MY_BANDURA, referenceHz, STRING_COUNT, suggestNotes, type InstrumentDef, type NoteProblem } from '../instrument';
import { SEARCH_CENTS, WIZARD_SEARCH_CENTS, type StringTake } from '../recognition/recording';

export { wizardBandura } from './save/bandura';
export { TAKE_TAIL_SECONDS, TAKE_TIMEOUT_SECONDS, watchTake, type TakeStatus, type TakeWatch } from './take/watch';

/** One string's take and the transposition at the time (X7 compares it with the current one). */
export interface RowTake {
  readonly result: StringTake;
  readonly transposition: number;
}

export interface WizardInput {
  /** Recalibration: the bandura as stored. null = a new bandura (expected notes = the «Моя бандура» layout). */
  readonly stored: InstrumentDef | null;
  /** Whole semitones, written → sounding. */
  readonly transposition: number;
  /** Per string (index = order − 1): a written MIDI note set by hand, else null. */
  readonly manual: readonly (number | null)[];
  /** Per string: its latest take, else null. */
  readonly takes: readonly (RowTake | null)[];
}

export type NoteSource = 'layout' | 'stored' | 'suggested' | 'manual';
export type RowState = 'unrecorded' | 'ok' | 'no-pluck' | 'two-plucks' | 'retune-warning' | 'transposition-changed';

/** Where a take of the string is searched: ±searchCents around hz. */
export interface Prior {
  readonly hz: number;
  readonly searchCents: number;
}

export interface WizardRow {
  readonly order: number;
  /** Written MIDI note the string gets. */
  readonly note: number;
  readonly noteSource: NoteSource;
  /** The note without the hand-set one (suggestion or expected): W8 shows it next to a ✎ note. */
  readonly autoNote: number;
  readonly state: RowState;
  /** Measured Hz of the latest ok take (also when transposition-changed: shown struck out); null otherwise. */
  readonly hz: number | null;
  /** What the string will store (W3 / W10). */
  readonly referenceHz: number;
  /** 1200·log2(hz / referenceHz); null without hz. */
  readonly cents: number | null;
  readonly prior: Prior;
  /** Named in one of the note problems. */
  readonly problem: boolean;
}

export interface WizardTable {
  /** In string order. */
  readonly rows: readonly WizardRow[];
  /** `checkNotes` of the note column; empty = the notes can be saved. */
  readonly problems: readonly NoteProblem[];
  /** Rows that are ok or retune-warning (X4 does not block). */
  readonly measured: number;
  /** Recalibration only (W11): strings whose note differs from the stored one, and whether T does. */
  readonly changed: { readonly orders: readonly number[]; readonly transposition: boolean } | null;
}

/** A measured string further than this from its reference: «Перестройте струну й перезапишіть» (X4). */
export const RETUNE_CENTS = 50;

/** log2 noise: |ΔT| = 6 semitones is exactly 600 cents and must not count as moved. */
const EPS_CENTS = 1e-6;
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

export function wizardTable(input: WizardInput): WizardTable {
  const { stored, transposition: t, manual, takes } = input;
  const base = [...(stored ?? MY_BANDURA).strings].sort((a, b) => a.order - b.order);
  const keepsStored = (i: number, note: number, at: number) => stored !== null && at === stored.transposition && note === base[i].writtenMidi;
  const priorOf = (i: number, note: number, at: number): Prior =>
    keepsStored(i, note, at) ? { hz: base[i].referenceHz, searchCents: SEARCH_CENTS } : { hz: equalTemperedHz(note, at), searchCents: WIZARD_SEARCH_CENTS };
  const expected = (i: number) => manual[i] ?? base[i].writtenMidi;
  const moved = (i: number, take: RowTake) =>
    take.transposition !== t && Math.abs(cents(priorOf(i, expected(i), t).hz, priorOf(i, expected(i), take.transposition).hz)) > WIZARD_SEARCH_CENTS + EPS_CENTS;

  const valid = base.map((_, i) => {
    const take = takes[i];
    return take && take.result.kind === 'ok' && !moved(i, take) ? take.result.hz : null;
  });
  const suggestions = suggestNotes(valid, t);
  const suggest = stored === null || t !== stored.transposition;
  const offset = stored ? suggestNotes(base.map((s) => s.referenceHz), stored.transposition).offsetCents : suggestions.offsetCents;

  const rows = base.map((s, i): WizardRow => {
    const suggested = suggest ? suggestions.notes[i] : null;
    const autoNote = suggested ? suggested.writtenMidi : s.writtenMidi;
    const note = manual[i] ?? autoNote;
    const noteSource: NoteSource = manual[i] != null ? 'manual' : suggested ? 'suggested' : stored ? 'stored' : 'layout';
    const reference = keepsStored(i, note, t) ? s.referenceHz : referenceHz(note, t, offset);
    const take = takes[i];
    const hz = take?.result.kind === 'ok' ? take.result.hz : null;
    const off = hz === null ? null : cents(hz, reference);
    const state: RowState = !take
      ? 'unrecorded'
      : take.result.kind !== 'ok'
        ? take.result.kind
        : moved(i, take)
          ? 'transposition-changed'
          : Math.abs(off!) > RETUNE_CENTS
            ? 'retune-warning'
            : 'ok';
    return { order: s.order, note, noteSource, autoNote, state, hz, referenceHz: reference, cents: off, prior: priorOf(i, note, t), problem: false };
  });

  const problems = checkNotes(rows.map((r) => r.note));
  const marked = new Set(problems.flatMap((p) => p.orders));
  return {
    rows: rows.map((r) => (marked.has(r.order) ? { ...r, problem: true } : r)),
    problems,
    measured: rows.filter((r) => r.state === 'ok' || r.state === 'retune-warning').length,
    changed: stored
      ? { orders: rows.filter((r, i) => r.note !== base[i].writtenMidi).map((r) => r.order), transposition: t !== stored.transposition }
      : null,
  };
}

/** 21 empty slots (no hand-set note / no take). */
export function emptyRow<T>(): (T | null)[] {
  return Array.from({ length: STRING_COUNT }, () => null);
}
