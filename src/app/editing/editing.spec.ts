import { TestBed } from '@angular/core/testing';
import { myBandura } from '../../core/instrument';
import type { Library } from '../../core/library';
import { fixture } from '../../core/fixtures/load';
import { Fraction, importMusicXml, type Score } from '../../core/score';
import { Autosave } from '../library/autosave';
import { LIBRARY } from '../library/library-session';
import { describeMissing } from '../missing-notes/describe-missing';
import { PlayerSession } from '../session/player-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { EditSession } from './edit-session';
import { GRIDS } from './grid';
import { EditHistory } from './history';
import { keyAction, type KeyPress } from './keyboard';

const demo = () => importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
/** Bandura note by written pitch (the fixture has each once). */
const idOf = (s: Score, midi: number) => s.notes.find((n) => n.partId === 'P2' && n.pitchMidi === midi)!.id;

describe('EditHistory', () => {
  it('undoes and redoes whole states; a new edit drops the redo branch; old states fall off past the limit', () => {
    const h = new EditHistory<string>(2);
    expect(h.undo('a')).toBeNull();
    h.push('a');
    h.push('b');
    h.push('c'); // 'a' falls off
    expect(h.undo('d')).toBe('c');
    expect(h.undo('c')).toBe('b');
    expect(h.canUndo).toBe(false);
    expect(h.redo('b')).toBe('c');
    h.push('c');
    expect(h.canRedo).toBe(false);
  });
});

describe('keyAction', () => {
  const k = (key: string, mods: Partial<KeyPress> = {}): KeyPress => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });

  it('undo / redo always, on Latin and Ukrainian layouts', () => {
    expect(keyAction(k('z', { ctrlKey: true }), false)).toBe('undo');
    expect(keyAction(k('Z', { ctrlKey: true, shiftKey: true }), false)).toBe('redo');
    expect(keyAction(k('y', { ctrlKey: true }), false)).toBe('redo');
    expect(keyAction(k('я', { metaKey: true }), true)).toBe('undo');
    expect(keyAction(k('r', { ctrlKey: true }), true)).toBeNull(); // reload stays the browser's
  });

  it('editing keys only in «Редагувати», without modifiers', () => {
    expect(keyAction(k('Delete'), true)).toBe('delete');
    expect(keyAction(k('Backspace'), true)).toBe('delete');
    expect(keyAction(k('L'), true)).toBe('hand-left');
    expect(keyAction(k('к'), true)).toBe('hand-right');
    expect(keyAction(k('0'), true)).toBe('hand-none');
    expect(keyAction(k('g'), true)).toBe('grace');
    expect(keyAction(k('Escape'), true)).toBe('clear-selection');
    expect(keyAction(k('Delete'), false)).toBeNull();
    expect(keyAction(k('l', { altKey: true }), true)).toBeNull();
  });
});

describe('EditSession', () => {
  let edit: EditSession;
  let session: PlayerSession;
  let transport: SilentTransport;

  beforeEach(() => {
    transport = new SilentTransport(() => 0);
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: transport },
        { provide: LIBRARY, useValue: null },
      ],
    });
    edit = TestBed.inject(EditSession);
    session = TestBed.inject(PlayerSession);
    session.load('Демо', demo());
  });

  const score = () => session.piece()!.score;

  it('applies an edit: new Score and Timeline in the player, position, loop and tempo kept', () => {
    session.seek(1.5);
    session.selectLoop({ from: 0.5, to: 2.5 });
    session.setTempo(0.5);
    const before = session.piece()!;
    expect(edit.apply({ kind: 'string', ids: [idOf(before.score, 66)], stringId: 's9' })).toBe(true);
    const after = session.piece()!;
    expect(after.score).not.toBe(before.score);
    expect(after.timeline.missing).toEqual([]);
    expect(after.name).toBe('Демо');
    expect(transport.state()).toMatchObject({ position: 1.5, loop: { from: 0.5, to: 2.5 }, tempoFactor: 0.5 });
    expect(session.loopRange()).toEqual({ from: 0.5, to: 2.5 });
  });

  it('a playing piece keeps playing after an edit', async () => {
    session.togglePlay();
    await Promise.resolve();
    edit.apply({ kind: 'hand', ids: [idOf(score(), 74)], hand: 'L' });
    await Promise.resolve();
    expect(session.playing()).toBe(true);
  });

  it('an edit that changes nothing is not in the history', () => {
    expect(edit.apply({ kind: 'hand', ids: [idOf(score(), 62)], hand: 'L' })).toBe(false); // already «л.р.»
    expect(edit.canUndo()).toBe(false);
  });

  it('undo / redo walk the history; a new piece starts over', () => {
    const original = score();
    edit.apply({ kind: 'delete', ids: [idOf(original, 62)] });
    const deleted = score();
    expect(edit.canUndo()).toBe(true);
    expect(edit.undo()).toBe(true);
    expect(score()).toBe(original);
    expect(edit.canRedo()).toBe(true);
    expect(edit.redo()).toBe(true);
    expect(score()).toBe(deleted);

    session.load('Інше', demo());
    expect(edit.canUndo()).toBe(false);
    expect(edit.undo()).toBe(false);
  });

  it('selection: replace, add, toggle; pruned when notes go; empty for another piece', () => {
    const [a, b] = [idOf(score(), 62), idOf(score(), 65)];
    edit.select([a]);
    edit.select([b], 'add');
    expect([...edit.selection()]).toEqual([a, b]);
    edit.select([a], 'toggle');
    expect([...edit.selection()]).toEqual([b]);
    edit.select([a], 'add');
    expect(edit.key('delete')).toBe(true);
    expect(edit.selection().size).toBe(0);
    expect(score().notes.some((n) => n.id === a)).toBe(false);

    edit.select([idOf(score(), 74)]);
    session.load('Інше', demo());
    expect(edit.selection().size).toBe(0);
  });

  it('keys act on the selection: hand, grace (back with one grid step), Esc', () => {
    const d5 = idOf(score(), 74);
    edit.select([d5]);
    edit.key('hand-left');
    expect(score().notes.find((n) => n.id === d5)!.hand).toBe('L');
    edit.key('hand-none');
    expect(score().notes.find((n) => n.id === d5)!.hand).toBeUndefined();
    edit.grid.set(GRIDS[2]); // 1/16
    edit.key('grace');
    expect(score().notes.find((n) => n.id === d5)!.grace).toBeDefined();
    edit.key('grace');
    expect(score().notes.find((n) => n.id === d5)!.duration).toEqual(Fraction.of(1, 4));
    expect(edit.key('clear-selection')).toBe(true);
    expect(edit.key('delete')).toBe(false);
  });

  it('turning «Редагувати» off drops the selection; it cannot be on without a piece', () => {
    edit.setEditing(true);
    expect(edit.editing()).toBe(true);
    edit.select([idOf(score(), 62)]);
    edit.setEditing(false);
    expect(edit.selection().size).toBe(0);
  });

  it('a manual string moves a note from the missing list to the «chosen» list and back', () => {
    const fSharp = idOf(score(), 66);
    edit.setString(fSharp, 's9');
    const report = describeMissing(session.piece(), myBandura)!;
    expect(report.title).toBeNull();
    expect(report.items).toEqual([]);
    expect(report.chosen.map((i) => [i.id, i.stringId])).toEqual([[fSharp, 's9']]);
    edit.setString(fSharp, null);
    const back = describeMissing(session.piece(), myBandura)!;
    expect(back.items.map((i) => i.id)).toEqual([fSharp]);
    expect(back.chosen).toEqual([]);
  });
});

describe('Autosave', () => {
  const s = (title: string) => ({ ...demo(), title });
  const fakeLibrary = () => {
    const calls: string[] = [];
    const lib: Pick<Library, 'save' | 'snapshot'> = {
      save: async (id, score) => {
        calls.push(`save ${id} ${score.title}`);
        return { rev: 2, changed: true, version: null };
      },
      snapshot: async (id, reason) => {
        calls.push(`snapshot ${id} ${reason}`);
        return { version: { id: 'v', compositionId: id, rev: 1, createdAt: 0, reason: reason! }, created: true };
      },
    };
    return { lib, calls };
  };

  afterEach(() => vi.useRealTimers());

  it('first edit: a «before-edit» version, then one debounced save of the newest Score', async () => {
    vi.useFakeTimers();
    const { lib, calls } = fakeLibrary();
    const auto = new Autosave(lib, () => undefined, 1000);
    auto.edited('A', s('1'), true);
    auto.edited('A', s('2'), false);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toEqual(['snapshot A before-edit']);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toEqual(['snapshot A before-edit', 'save A 2']);
  });

  it('flush writes at once; another entry’s pending edit is written first; errors are reported', async () => {
    const { lib, calls } = fakeLibrary();
    const errors: string[] = [];
    const auto = new Autosave({ ...lib, save: async (id, score) => (id === 'X' ? Promise.reject(new Error('boom')) : lib.save(id, score)) }, (what) => errors.push(what), 60_000);
    auto.edited('A', s('a'), false);
    auto.edited('B', s('b'), false);
    await auto.flush();
    expect(calls).toEqual(['save A a', 'save B b']);
    auto.edited('X', s('x'), false);
    await auto.flush();
    expect(errors).toEqual(['зберегти правки']);
    await auto.flush(); // nothing pending, queue still alive
  });
});
