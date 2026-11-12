import type { Instrument, StringGroup } from '../../../core/instrument';
import { Fraction, type Hand, type Score } from '../../../core/score';
import type { Timeline } from '../../../core/timeline';
import { buildVoiceLane, type VoiceLane } from './voice-lane';

export const MISSING_ROW_LABEL = 'поза строєм';

export interface RollRow {
  label: string;
  kind: StringGroup | 'missing';
}

export interface RollNote {
  /** Score note id (a merged same-string duplicate shows the first one: timeline rules/same-string.ts). */
  id: string;
  row: number;
  /** Composition seconds at 100 % tempo. */
  t0: number;
  t1: number;
  hand?: Hand;
  grace: boolean;
  /** No string on this bandura: drawn in the «поза строєм» row. */
  missing: boolean;
}

/** What the piano roll draws, independent of pixels. Rows: treble string on top, bass below, «поза строєм» last. */
export interface RollModel {
  rows: RollRow[];
  /** Sorted by t0. */
  notes: RollNote[];
  /** Longest note, so a visible window can be found with one binary search. */
  longest: number;
  duration: number;
  systemTimes: number[];
  /** Voice part (F16) for the lane above the rows; null when the score has none. */
  voice: VoiceLane | null;
}

export function buildRollModel(instrument: Instrument, piece: { score: Score; timeline: Timeline } | null): RollModel {
  const strings = [...instrument.strings].sort((a, b) => b.order - a.order);
  const rows: RollRow[] = [
    ...strings.map((s): RollRow => ({ label: `${s.order} ${s.name}`, kind: s.group })),
    { label: MISSING_ROW_LABEL, kind: 'missing' },
  ];
  if (!piece) return { rows, notes: [], longest: 0, duration: 0, systemTimes: [], voice: null };

  const { score, timeline } = piece;
  const rowOf = new Map(strings.map((s, i) => [s.id, i]));
  const missingRow = rows.length - 1;
  const secPerQuarter = 60 / score.tempoBpm;

  const notes: RollNote[] = [
    ...timeline.events.map(
      (e): RollNote => ({
        id: e.noteId,
        row: rowOf.get(e.stringId) ?? missingRow,
        t0: e.tOn,
        t1: e.tOff,
        ...(e.hand ? { hand: e.hand } : {}),
        grace: e.grace,
        missing: false,
      }),
    ),
    ...timeline.missing.map((n): RollNote => {
      const t0 = Fraction.toNumber(n.start) * secPerQuarter;
      return { id: n.id, row: missingRow, t0, t1: t0 + Fraction.toNumber(n.duration) * secPerQuarter, grace: !!n.grace, missing: true };
    }),
  ].sort((a, b) => a.t0 - b.t0);

  const voice = buildVoiceLane(timeline.melody);
  return {
    rows,
    notes,
    longest: notes.reduce((m, n) => Math.max(m, n.t1 - n.t0), 0),
    duration: Math.max(notes.reduce((d, n) => Math.max(d, n.t1), timeline.duration), voice?.duration ?? 0),
    systemTimes: timeline.systemTimes,
    voice,
  };
}
