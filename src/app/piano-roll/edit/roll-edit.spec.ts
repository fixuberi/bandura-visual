import { createInstrument, MY_BANDURA } from '../../../core/instrument';
import { Fraction, type Note, type Score } from '../../../core/score';
import { spell } from '../../../core/score/model/spelling';
import { buildTimeline } from '../../../core/timeline';
import { buildRollModel } from '../model/roll-model';
import type { RollLayout } from '../view/layout';
import { RollGesture, type RollPointer } from './gesture';
import { noteAt, notesIn } from './hit-test';
import { gridTimes, planAdd, planMove, planResize, stringOfRow } from './plan';

const myBandura = createInstrument(MY_BANDURA);

const q = (n: number, d = 1) => Fraction.of(n, d);
const note = (id: string, pitchMidi: number, start: Fraction, duration: Fraction, extra: Partial<Note> = {}): Note => ({
  id,
  partId: 'P1',
  staff: 'treble',
  voice: 1,
  pitchMidi,
  spelling: spell(pitchMidi),
  start,
  duration,
  ...extra,
});

/** Tempo 60 (1 quarter = 1 s); systems [0, 4) and [4, 8). Rows: 0 = string 21 … 20 = string 1, 21 = «поза строєм». */
const score: Score = {
  id: 's',
  title: 't',
  tempoBpm: 60,
  systems: [
    { index: 0, page: 1, start: q(0), end: q(4) },
    { index: 1, page: 1, start: q(4), end: q(8) },
  ],
  parts: [{ id: 'P1', role: 'bandura' }],
  notes: [
    note('a', 62, q(0), q(1)), // string 7 → row 14
    note('b', 64, q(1), q(1)), // string 8 → row 13
    note('g', 65, q(3), q(0), { grace: { group: 'g1', index: 0 } }),
    note('c', 67, q(3), q(1)), // string 10 → row 11
    note('m', 66, q(5), q(1)), // no string → row 21
  ],
  source: 'musicxml',
};
const eighth = q(1, 2);

describe('roll edit: rows ↔ strings, plans', () => {
  it('maps rows to strings, top row = highest string, the last row has none', () => {
    expect(stringOfRow(myBandura, 0)?.order).toBe(21);
    expect(stringOfRow(myBandura, 20)?.order).toBe(1);
    expect(stringOfRow(myBandura, 21)).toBeNull();
    expect(stringOfRow(myBandura, -1)).toBeNull();
  });

  it('double-click adds a note in the grid cell under the pointer, one step long, on that string', () => {
    const add = planAdd(score, myBandura, 13, 2.7, eighth)!;
    expect(add).toMatchObject({ kind: 'add', stringId: 's8', start: q(5, 2), duration: eighth, id: 'n1' });
    expect(planAdd(score, myBandura, 21, 2.7, eighth)).toBeNull();
    expect(planAdd(score, myBandura, 13, 99, eighth)!.start).toEqual(q(15, 2)); // past the end: last cell
  });

  it('move: the anchor snaps to its system grid, rows become strings, both clamped', () => {
    const plan = planMove(score, myBandura, ['a', 'b'], 'a', 0.8, -2, eighth);
    expect(plan.edit).toMatchObject({ by: q(1), strings: 2 });
    expect(plan.dt).toBe(1);
    expect(plan.dRows).toBe(-2);
    expect(planMove(score, myBandura, ['a'], 'a', 0.2, 1, eighth).edit.by).toEqual(q(0)); // < half a step: time kept
    expect(planMove(score, myBandura, ['b'], 'b', 5, 0, eighth).edit.by).toEqual(q(2)); // clamped to the system end
  });

  it('resize: the end snaps to the grid, at least one cell; the selection follows the grabbed note', () => {
    const plan = planResize(score, new Set(['a', 'b']), 'a', 2.3, eighth)!;
    expect(plan.edit).toEqual({ kind: 'duration', ids: ['a', 'b'], duration: q(5, 2) });
    expect(plan.t1).toBe(2.5);
    expect(planResize(score, new Set(), 'b', 0.2, eighth)!.edit).toEqual({ kind: 'duration', ids: ['b'], duration: eighth });
    expect(planResize(score, new Set(), 'g', 4, eighth)).toBeNull();
  });

  it('grid lines per system, skipped when too dense', () => {
    expect(gridTimes(score, q(1), 0, 8, 0.1)).toEqual([1, 2, 3, 5, 6, 7]);
    expect(gridTimes(score, q(1, 6), 0, 8, 0.5)).toEqual([]);
  });
});

describe('roll edit: hit test', () => {
  const model = buildRollModel(myBandura, { score, timeline: buildTimeline(score, myBandura) });
  // 100 px per second from x = 0, rows 10 px tall from y = 0.
  const l: RollLayout = { win: { start: 0, pxPerSec: 100, left: 0, width: 800 }, rowsTop: 0, rowH: 10, rowCount: 22 };

  it('finds the note under the pointer and its right-edge handle', () => {
    expect(noteAt(model, l, 50, 145)).toEqual({ id: 'a', edge: false });
    expect(noteAt(model, l, 97, 145)).toEqual({ id: 'a', edge: true });
    expect(noteAt(model, l, 150, 145)).toBeNull();
    expect(noteAt(model, l, 550, 215)).toEqual({ id: 'm', edge: false });
    expect(noteAt(model, l, 50, -5)).toBeNull();
  });

  it('a marquee selects every note it touches', () => {
    expect(notesIn(model, l, { x: 50, y: 125, w: 100, h: 30 }).sort()).toEqual(['a', 'b']);
    expect(notesIn(model, l, { x: 700, y: 0, w: 50, h: 220 })).toEqual([]);
  });
});

describe('roll edit: gesture', () => {
  const at = (x: number, y = 0, row = 0): RollPointer => ({ x, y, t: x / 100, row });

  it('press on a note selects it; drag moves the selection', () => {
    const g = new RollGesture();
    expect(g.down(at(0), { id: 'a', edge: false }, false, new Set())).toEqual({ kind: 'select', ids: ['a'], mode: 'replace' });
    expect(g.move(at(2))).toBeNull(); // below the drag threshold
    expect(g.move(at(50, 0, 1))).toEqual({ kind: 'move', anchorId: 'a', dt: 0.5, dRows: 1 });
    expect(g.up(at(100, 0, 2))).toEqual({ kind: 'move', anchorId: 'a', dt: 1, dRows: 2 });
    expect(g.active).toBe(false);
  });

  it('a click inside a multi-selection narrows it; Ctrl/Shift toggles', () => {
    const g = new RollGesture();
    expect(g.down(at(10), { id: 'a', edge: false }, false, new Set(['a', 'b']))).toEqual({ kind: 'none' });
    expect(g.up(at(10))).toEqual({ kind: 'select', ids: ['a'], mode: 'replace' });
    expect(g.down(at(10), { id: 'b', edge: false }, true, new Set(['a']))).toEqual({ kind: 'select', ids: ['b'], mode: 'toggle' });
    expect(g.active).toBe(false);
  });

  it('right edge drags the duration', () => {
    const g = new RollGesture();
    g.down(at(98), { id: 'a', edge: true }, false, new Set(['a']));
    expect(g.up(at(230))).toEqual({ kind: 'resize', id: 'a', t: 2.3 });
  });

  it('empty space: drag = marquee (additive with modifiers), click = clear', () => {
    const g = new RollGesture();
    g.down(at(100, 50), null, false, new Set());
    expect(g.move(at(40, 10))).toEqual({ kind: 'marquee', box: { x: 40, y: 10, w: 60, h: 40 } });
    expect(g.up(at(40, 10))).toEqual({ kind: 'marquee', box: { x: 40, y: 10, w: 60, h: 40 }, additive: false });
    g.down(at(100), null, false, new Set(['a']));
    expect(g.up(at(101))).toEqual({ kind: 'select', ids: [], mode: 'replace' });
    g.down(at(100), null, true, new Set(['a']));
    expect(g.up(at(100))).toEqual({ kind: 'none' });
  });
});
