import { myBandura } from '../../instrument';
import { fixture } from '../../fixtures/load';
import { buildTimeline } from '../../timeline';
import { exportMusicXml, importMusicXml } from '../index';
import { Fraction } from '../model/fraction';
import type { Note, Score } from '../model/score';
import { spell } from '../model/spelling';
import { applyEdit, clampMove, nextNoteId, stringOrderOf, type ScoreEdit } from './index';

const q = (n: number, d = 1) => Fraction.of(n, d);

function note(id: string, pitchMidi: number, start: Fraction, duration: Fraction, extra: Partial<Note> = {}): Note {
  return { id, partId: 'P1', staff: 'treble', voice: 1, pitchMidi, spelling: spell(pitchMidi), start, duration, ...extra };
}

/** Tempo 60 (1 quarter = 1 s), two systems [0, 4) and [4, 8). */
function score(notes: Note[], systems: [number, number][] = [[0, 4], [4, 8]]): Score {
  return {
    id: 's',
    title: 't',
    tempoBpm: 60,
    systems: systems.map(([a, b], index) => ({ index, page: 1, start: q(a), end: q(b) })),
    parts: [{ id: 'P1', role: 'bandura' }],
    notes,
    source: 'musicxml',
  };
}

const edit = (s: Score, e: ScoreEdit) => applyEdit(s, e, myBandura);
const byId = (s: Score, id: string) => s.notes.find((n) => n.id === id)!;
const frac = (f: Fraction) => Fraction.toString(f);

describe('score edits', () => {
  // D4 = string 7 «ре», E4 = 8, A4 = 11, B♭4 = 12, D6 = 21 (top), F♯4 = no string.
  const base = () =>
    score([
      note('n1', 62, q(0), q(1)),
      note('n2', 64, q(1), q(1), { hand: 'R' }),
      note('n3', 50, q(2), q(1), { staff: 'bass', voice: 5 }),
      note('n4', 66, q(4), q(1)),
    ]);

  it('adds a note on a string: written pitch, spelling, staff and voice from the register, next id, sorted', () => {
    const s = base();
    const frozen = JSON.stringify(s);
    const out = edit(s, { kind: 'add', stringId: 's12', start: q(1, 2), duration: q(1, 2) });
    expect(JSON.stringify(s)).toBe(frozen); // input untouched
    const added = byId(out, 'n5');
    expect(added).toMatchObject({ pitchMidi: 70, spelling: { step: 'B', alter: -1, octave: 4 }, staff: 'treble', voice: 1 });
    expect(out.notes.map((n) => n.id)).toEqual(['n1', 'n5', 'n2', 'n3', 'n4']);
    expect(out.notes[0]).toBe(s.notes[0]); // untouched notes are shared

    const bass = byId(edit(s, { kind: 'add', stringId: 's4', start: q(3), duration: q(1, 3), id: 'x' }), 'x');
    expect(bass).toMatchObject({ pitchMidi: 50, staff: 'bass', voice: 5, tuplet: { actual: 3, normal: 2 } });
    expect(nextNoteId(s.notes)).toBe('n5');
  });

  it('a new note past its system end grows the system and shifts what follows', () => {
    const out = edit(base(), { kind: 'add', stringId: 's7', start: q(7, 2), duration: q(1) });
    expect(out.systems.map((x) => [frac(x.start), frac(x.end)])).toEqual([['0', '9/2'], ['9/2', '17/2']]);
    expect(frac(byId(out, 'n4').start)).toBe('9/2');
  });

  it('deletes notes and renumbers the grace group they leave', () => {
    const s = score([
      note('g1', 62, q(1), q(0), { grace: { group: 'g1', index: 0 } }),
      note('g2', 64, q(1), q(0), { grace: { group: 'g1', index: 1 } }),
      note('m', 65, q(1), q(1)),
    ]);
    const out = edit(s, { kind: 'delete', ids: ['g1'] });
    expect(out.notes.map((n) => [n.id, n.grace?.index])).toEqual([['g2', 0], ['m', undefined]]);
    expect(edit(s, { kind: 'delete', ids: ['nope'] })).toBe(s);
  });

  it('moves in time inside the note’s system only (clamped for the whole selection)', () => {
    const s = base();
    expect(frac(byId(edit(s, { kind: 'move', ids: ['n1'], by: q(1, 2), strings: 0 }), 'n1').start)).toBe('1/2');
    // n3 ends at 3: at most +1 inside [0, 4); n1 moves by the same clamped amount.
    const out = edit(s, { kind: 'move', ids: ['n1', 'n3'], by: q(3), strings: 0 });
    expect([frac(byId(out, 'n1').start), frac(byId(out, 'n3').start)]).toEqual(['1', '3']);
    expect(edit(s, { kind: 'move', ids: ['n1'], by: q(-1), strings: 0 })).toBe(s); // already at the system start
    expect(frac(clampMove(s, myBandura, ['n4'], q(-2), 0).by)).toBe('0'); // n4 is in [4, 8)
  });

  it('moves to another string: that string’s pitch and spelling, no manual string', () => {
    const s = score([note('a', 69, q(0), q(1), { stringOverride: 's5' }), note('b', 69, q(0), q(1))]);
    expect(stringOrderOf(s.notes[0], myBandura)).toBe(5);
    const up = edit(s, { kind: 'move', ids: ['b'], by: q(0), strings: 1 });
    expect(byId(up, 'b')).toMatchObject({ pitchMidi: 70, spelling: { step: 'B', alter: -1, octave: 4 } });
    const fromOverride = byId(edit(s, { kind: 'move', ids: ['a'], by: q(0), strings: 1 }), 'a');
    expect(fromOverride.pitchMidi).toBe(57); // string 6 «ля» A3
    expect(fromOverride.stringOverride).toBeUndefined();
  });

  it('clamps string steps at the ends; a note without a string counts as string 0', () => {
    const s = score([note('top', 86, q(0), q(1)), note('low', 50, q(0), q(1)), note('off', 66, q(1), q(1))]);
    expect(clampMove(s, myBandura, ['top', 'low'], q(0), 3).strings).toBe(0);
    expect(clampMove(s, myBandura, ['top', 'low'], q(0), -9).strings).toBe(-3);
    const lifted = edit(s, { kind: 'move', ids: ['off'], by: q(0), strings: 2 });
    expect(byId(lifted, 'off').pitchMidi).toBe(43); // string 2 «Соль»
    expect(edit(s, { kind: 'move', ids: ['off'], by: q(0), strings: -1 })).toBe(s);
  });

  it('a partly moved grace group splits; the rest is renumbered', () => {
    const s = score([
      note('g1', 62, q(2), q(0), { grace: { group: 'g7', index: 0 } }),
      note('g2', 64, q(2), q(0), { grace: { group: 'g7', index: 1 } }),
      note('m', 65, q(2), q(1)),
    ]);
    const out = edit(s, { kind: 'move', ids: ['g2'], by: q(1), strings: 0 });
    expect(byId(out, 'g2').grace).toEqual({ group: 'g8', index: 0 });
    expect(byId(out, 'g1').grace).toEqual({ group: 'g7', index: 0 });
    const whole = edit(s, { kind: 'move', ids: ['g1', 'g2', 'm'], by: q(1), strings: 0 });
    expect(whole.notes.map((n) => [n.id, frac(n.start), n.grace?.group])).toEqual([
      ['g1', '3', 'g7'],
      ['g2', '3', 'g7'],
      ['m', '3', undefined],
    ]);
  });

  it('sets duration (main notes only) with a fitting tuplet mark; growing past the system shifts what follows', () => {
    const s = base();
    expect(byId(edit(s, { kind: 'duration', ids: ['n1'], duration: q(1, 3) }), 'n1').tuplet).toEqual({ actual: 3, normal: 2 });
    const longer = edit(s, { kind: 'duration', ids: ['n3'], duration: q(3) });
    expect(longer.systems.map((x) => frac(x.end))).toEqual(['5', '9']);
    expect(frac(byId(longer, 'n4').start)).toBe('5');
    expect(edit(s, { kind: 'duration', ids: ['n1'], duration: q(1) })).toBe(s);
  });

  it('a tie already sticking out of its system grows it only by what it got longer', () => {
    const s = score([note('tie', 62, q(3), q(2)), note('next', 64, q(4), q(1))]);
    expect(edit(s, { kind: 'duration', ids: ['tie'], duration: q(3, 2) }).systems[0].end).toEqual(q(4));
    const out = edit(s, { kind: 'duration', ids: ['tie'], duration: q(3) });
    expect(frac(out.systems[0].end)).toBe('5');
    expect(frac(byId(out, 'next').start)).toBe('5');
  });

  it('sets and clears the hand', () => {
    const s = base();
    const left = edit(s, { kind: 'hand', ids: ['n1', 'n2'], hand: 'L' });
    expect(left.notes.slice(0, 2).map((n) => n.hand)).toEqual(['L', 'L']);
    expect('hand' in byId(edit(s, { kind: 'hand', ids: ['n2'], hand: null }), 'n2')).toBe(false);
    expect(edit(s, { kind: 'hand', ids: ['n2'], hand: 'R' })).toBe(s);
  });

  it('G turns notes into graces of the next main note, and back', () => {
    const s = score([note('a', 62, q(1, 2), q(1, 2), { tuplet: { actual: 3, normal: 2 } }), note('m', 65, q(1), q(1))]);
    const graced = edit(s, { kind: 'grace', ids: ['a'], duration: q(1, 4) });
    expect(byId(graced, 'a')).toMatchObject({ start: q(1), duration: q(0), grace: { group: 'g1', index: 0 } });
    expect(byId(graced, 'a').tuplet).toBeUndefined();
    expect(graced.notes.map((n) => n.id)).toEqual(['a', 'm']);

    const tl = buildTimeline(graced, myBandura);
    const g = tl.events.find((e) => e.noteId === 'a')!;
    expect(g.grace).toBe(true);
    expect(g.tOn).toBeLessThan(1);

    const back = byId(edit(graced, { kind: 'grace', ids: ['a'], duration: q(1, 4) }), 'a');
    expect(back.grace).toBeUndefined();
    expect(back).toMatchObject({ start: q(1), duration: q(1, 4) });
  });

  it('G joins a group already on that main note, before its members; chord graces share an index', () => {
    const s = score([
      note('x', 62, q(0), q(1, 2)),
      note('y', 64, q(0), q(1, 2)),
      note('old', 65, q(1), q(0), { grace: { group: 'g3', index: 0 } }),
      note('m', 67, q(1), q(1)),
    ]);
    const out = edit(s, { kind: 'grace', ids: ['x', 'y'], duration: q(1, 4) });
    expect(['x', 'y', 'old'].map((id) => byId(out, id).grace)).toEqual([
      { group: 'g3', index: 0 },
      { group: 'g3', index: 0 },
      { group: 'g3', index: 1 },
    ]);
  });

  it('sets and clears a manual string; an unknown string is ignored', () => {
    const s = base();
    const set = edit(s, { kind: 'string', ids: ['n4'], stringId: 's9' });
    expect(byId(set, 'n4').stringOverride).toBe('s9');
    expect(buildTimeline(set, myBandura).missing).toEqual([]);
    expect(buildTimeline(edit(set, { kind: 'string', ids: ['n4'], stringId: null }), myBandura).missing.map((n) => n.id)).toEqual(['n4']);
    expect(edit(s, { kind: 'string', ids: ['n4'], stringId: 'nope' })).toBe(s);
  });

  it('edited real scores still export and re-import', () => {
    let s = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    s = edit(s, { kind: 'add', stringId: 's9', start: q(1), duration: q(1, 3) });
    s = edit(s, { kind: 'delete', ids: [s.notes[0].id] });
    s = edit(s, { kind: 'hand', ids: s.notes.map((n) => n.id), hand: 'L' });
    const again = importMusicXml(exportMusicXml(s));
    expect(again.notes.length).toBe(s.notes.length);
    expect(again.notes.every((n) => n.hand === 'L')).toBe(true);
  });
});
