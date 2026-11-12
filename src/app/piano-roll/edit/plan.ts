import type { Instrument, StringDef } from '../../../core/instrument';
import { Fraction, type Score } from '../../../core/score';
import { clampMove, nextNoteId, systemAt, type ScoreEdit } from '../../../core/score/edit';
import { quartersAt, secondsAt, snapSeconds, systemAtSeconds } from '../../../core/timeline';

/**
 * Where a pointer gesture lands in the Score: seconds and rows (what the roll shows) → an exact `ScoreEdit`
 * (Fractions on the grid of the note's own system). Pure; the same functions give the drag preview and the edit
 * committed on pointer-up, so what you see while dragging is what you get.
 *
 * Rows: 0 = top string (highest order) … N−1 = string 1, N = «поза строєм» (string order 0).
 */

/** String shown in a row, null for «поза строєм» and outside the rows. */
export function stringOfRow(instrument: Instrument, row: number): StringDef | null {
  const count = instrument.strings.length;
  if (row < 0 || row >= count) return null;
  return instrument.strings.find((s) => s.order === count - row) ?? null;
}

/** Double-click on an empty cell: a note on that string in the grid cell under the pointer, one grid step long. */
export function planAdd(score: Score, instrument: Instrument, row: number, t: number, step: Fraction): Extract<ScoreEdit, { kind: 'add' }> | null {
  const string = stringOfRow(instrument, row);
  if (!string) return null;
  const system = systemAtSeconds(score, t);
  let start = snapSeconds(score, t, step, { system, mode: 'floor' });
  // Past the end of the piece the clamp lands on the system end: take the last cell instead.
  if (Fraction.cmp(start, system.end) >= 0) start = Fraction.max(system.start, Fraction.sub(system.end, step));
  return { kind: 'add', stringId: string.id, start, duration: step, id: nextNoteId(score.notes) };
}

export interface MovePlan {
  edit: Extract<ScoreEdit, { kind: 'move' }>;
  /** Preview offsets: seconds and rows (down = +). */
  dt: number;
  dRows: number;
}

/**
 * Dragging the selection by (dt seconds, dRows rows), grabbed at `anchorId`. Time: the anchor note's start snaps to
 * the grid of its own system (a drag shorter than half a step keeps the time, so a purely vertical drag never nudges
 * off-grid notes); the shift is then clamped so every note stays in its system. Rows: one row = one string.
 */
export function planMove(
  score: Score,
  instrument: Instrument,
  ids: readonly string[],
  anchorId: string,
  dt: number,
  dRows: number,
  step: Fraction,
): MovePlan {
  const anchor = score.notes.find((n) => n.id === anchorId);
  let by = Fraction.ZERO;
  if (anchor && Math.abs(quartersAt(score, dt)) >= Fraction.toNumber(step) / 2) {
    const target = snapSeconds(score, secondsAt(score, anchor.start) + dt, step, {
      system: systemAt(score.systems, anchor.start),
      clamp: false,
    });
    by = Fraction.sub(target, anchor.start);
  }
  const clamped = clampMove(score, instrument, ids, by, -Math.round(dRows));
  return {
    edit: { kind: 'move', ids, by: clamped.by, strings: clamped.strings },
    dt: secondsAt(score, clamped.by),
    dRows: -clamped.strings,
  };
}

export interface ResizePlan {
  edit: Extract<ScoreEdit, { kind: 'duration' }>;
  /** Preview: the grabbed note's new end, seconds. */
  t1: number;
}

/**
 * Dragging a note's right edge to second `t`: the end snaps to the grid of the note's system (it may pass the
 * system end — the system then grows); at least up to the next grid point after the start. The whole selection
 * gets that duration when the grabbed note is in it. Graces have no length → null.
 */
export function planResize(score: Score, selection: ReadonlySet<string>, id: string, t: number, step: Fraction): ResizePlan | null {
  const note = score.notes.find((n) => n.id === id);
  if (!note || note.grace) return null;
  const system = systemAt(score.systems, note.start);
  let end = snapSeconds(score, t, step, { system, clamp: false });
  if (Fraction.cmp(end, note.start) <= 0) {
    const k = Math.floor(Fraction.toNumber(Fraction.div(Fraction.sub(note.start, system.start), step)) + 1e-9) + 1;
    end = Fraction.add(system.start, Fraction.mul(step, Fraction.of(k)));
  }
  const duration = Fraction.sub(end, note.start);
  const ids = selection.has(id) ? [...selection] : [id];
  return { edit: { kind: 'duration', ids, duration }, t1: secondsAt(score, end) };
}

/** Grid lines (seconds) between `from` and `to`, per system from its start; none when closer than `minGap` seconds. */
export function gridTimes(score: Score, step: Fraction, from: number, to: number, minGap: number): number[] {
  const stepSec = secondsAt(score, step);
  if (stepSec < minGap) return [];
  const out: number[] = [];
  for (const s of score.systems) {
    const a = secondsAt(score, s.start);
    const b = secondsAt(score, s.end);
    if (b < from || a > to) continue;
    const k0 = Math.max(1, Math.ceil((from - a) / stepSec));
    for (let k = k0; a + k * stepSec < b - 1e-9 && a + k * stepSec <= to; k++) out.push(a + k * stepSec);
  }
  return out;
}
