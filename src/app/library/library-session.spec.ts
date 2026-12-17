import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../core/library';
import { fixture } from '../../core/fixtures/load';
import { importMusicXml } from '../../core/score';
import { EditSession } from '../editing/edit-session';
import { PlayerSession } from '../session/player-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { LIBRARY, LibrarySession } from './library-session';

const xmlFile = (name = 'Пісня.musicxml', file = 'voice-and-bandura') => new File([fixture(`musicxml/${file}.musicxml`)], name);
const page = (fileName: string, bytes: number[]) => ({ fileName, png: new Uint8Array(bytes), width: 100, height: 200, scale: 1 });

describe('LibrarySession', () => {
  let library: Library;
  let lib: LibrarySession;
  let session: PlayerSession;

  const setup = (withLibrary = true) => {
    localStorage.clear();
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: withLibrary ? library : null },
      ],
    });
    lib = TestBed.inject(LibrarySession);
    session = TestBed.inject(PlayerSession);
  };

  afterEach(() => library.close());

  it('saves an opened file, marks it current and does not duplicate it on reopening', async () => {
    setup();
    await lib.openFile(xmlFile());
    const id = lib.currentId()!;
    expect(id).toBeTruthy();
    expect(session.piece()?.name).toBe('Пісня');
    expect(lib.shelf().files.map((c) => [c.title, c.source])).toEqual([['Пісня', 'musicxml']]);
    expect(localStorage.getItem('bandura.lastComposition')).toBe(id);

    await lib.openFile(xmlFile('копія.musicxml'));
    expect(lib.currentId()).toBe(id);
    expect(lib.shelf().files).toHaveLength(1);
    expect(session.piece()?.name).toBe('Пісня'); // the stored title wins
  });

  it('a piece loaded without the library (demo) has no composition id and is not saved', async () => {
    setup();
    session.load('Демо', importMusicXml(fixture('musicxml/no-time-signature.musicxml')));
    expect(lib.currentId()).toBeNull();
    expect(await library.shelf()).toEqual({ scans: [], files: [], recordings: [] });
  });

  it('reopens the last composition on start; trashed or unknown → demo', async () => {
    setup();
    await lib.openFile(xmlFile());
    const id = lib.currentId()!;
    session.piece.set(null);
    const demo = vi.spyOn(session, 'openDemo').mockResolvedValue();

    await lib.reopenLast();
    expect(lib.currentId()).toBe(id);
    expect(demo).not.toHaveBeenCalled();

    await lib.moveToTrash(id);
    await lib.reopenLast();
    expect(demo).toHaveBeenCalledTimes(1);
    expect(lib.trashed().compositions.map((c) => c.id)).toEqual([id]);
    expect(lib.trashCount()).toBe(1);

    localStorage.setItem('bandura.lastComposition', 'gone');
    await lib.reopenLast();
    expect(demo).toHaveBeenCalledTimes(2);
  });

  it('renaming the playing composition renames the piece', async () => {
    setup();
    await lib.openFile(xmlFile());
    await lib.rename(lib.currentId()!, ' Нова ');
    expect(session.piece()?.name).toBe('Нова');
    expect(lib.shelf().files[0].title).toBe('Нова');
  });

  it('saveVersion and restoreVersion (the playing piece reloads)', async () => {
    setup();
    await lib.openFile(xmlFile());
    const id = lib.currentId()!;
    expect((await lib.saveVersion())?.created).toBe(false); // same as the first version

    const first = (await lib.history(id))[0];
    const original = session.piece()!.score;
    await library.save(id, { ...original, tempoBpm: original.tempoBpm + 10 });
    expect((await lib.saveVersion())?.created).toBe(true);

    await lib.restoreVersion(id, first.id);
    expect(session.piece()?.score.tempoBpm).toBe(original.tempoBpm);
    expect(lib.currentId()).toBe(id);
    expect((await lib.history(id)).length).toBe(2);
  });

  it('edits of a library entry: «before-edit» version first, then the edited Score is saved; «Зберегти версію» includes pending edits', async () => {
    setup();
    await lib.openFile(xmlFile());
    const id = lib.currentId()!;
    await library.save(id, { ...session.piece()!.score, tempoBpm: 99 }); // stored doc ≠ newest version
    const edit = TestBed.inject(EditSession);
    const target = session.piece()!.score.notes.find((n) => n.partId === 'P2')!.id;
    edit.apply({ kind: 'delete', ids: [target] });
    await lib.flushEdits();
    const stored = await library.get(id);
    expect(stored!.score.notes.some((n) => n.id === target)).toBe(false);
    expect((await lib.history(id)).map((v) => v.reason)).toEqual(['before-edit', 'create']);

    const second = stored!.score.notes.find((n) => n.partId === 'P2')!.id;
    edit.apply({ kind: 'delete', ids: [second] });
    await lib.saveVersion();
    const [manual] = await lib.history(id);
    expect(manual.reason).toBe('manual');
    expect((await library.get(id))!.score.notes.some((n) => n.id === second)).toBe(false);
    expect(session.piece()?.compositionId).toBe(id);
  });

  it('without IndexedDB the file still opens, nothing is saved', async () => {
    setup(false);
    expect(lib.available).toBe(false);
    await lib.openFile(xmlFile());
    expect(session.piece()?.name).toBe('Пісня.musicxml');
    expect(lib.currentId()).toBeNull();
    expect(session.error()).toBeNull();
  });

  it('scan ops: rename, type, to the trash with its compositions, restore, delete forever; the lists follow', async () => {
    setup();
    const score = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    await lib.keep({ ...score, source: 'omr' }, 'Скан', { pages: [page('p1.png', [1, 2])] });
    const [entry] = lib.shelf().scans;
    expect([entry.title, entry.type, entry.compositions.map((c) => c.title)]).toEqual(['Скан', 'composition', ['Скан']]);

    await lib.renameScan(entry.id, ' Етюди ');
    await lib.setScanType(entry.id, 'exercise');
    expect(lib.shelf().scans.map((x) => [x.title, x.type])).toEqual([['Етюди', 'exercise']]);

    await lib.scanToTrash(entry.id);
    expect(lib.shelf().scans).toEqual([]);
    expect(lib.trashed().scans.map((x) => [x.title, x.compositions.length])).toEqual([['Етюди', 1]]);
    expect(lib.trashCount()).toBe(1);

    await lib.restoreScan(entry.id);
    expect(lib.shelf().scans.map((x) => x.compositions.length)).toEqual([1]);
    expect(lib.trashCount()).toBe(0);

    await lib.scanToTrash(entry.id);
    await lib.purgeScan(entry.id);
    expect(lib.trashed()).toEqual({ scans: [], compositions: [] });
    expect(await library.get(entry.compositions[0].id)).toBeNull();
    expect(session.error()).toBeNull();
  });

  it('a failing operation ends in PlayerSession.error, the lists stay as they were', async () => {
    setup();
    await lib.openFile(xmlFile());
    const before = lib.shelf();
    await lib.renameScan('missing', 'Х');
    expect(session.error()).toMatch(/^Бібліотека: не вдалося перейменувати скан: скан не знайдено/);
    expect(lib.shelf()).toBe(before);

    vi.spyOn(library, 'shelf').mockRejectedValueOnce(new Error('диск'));
    await lib.refresh();
    expect(session.error()).toBe('Бібліотека: не вдалося прочитати бібліотеку: диск');
    expect(lib.shelf()).toBe(before);
  });

  it('keep: the playing piece becomes the current entry; a piece kept in the background (O7) changes neither the player nor the last one', async () => {
    setup();
    const playing = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    session.load('Грає', playing);
    const first = await lib.keep(playing, 'Грає');
    expect(first).toMatchObject({ title: 'Грає', existing: false, scanId: null });
    expect(lib.currentId()).toBe(first!.id);
    expect(localStorage.getItem('bandura.lastComposition')).toBe(first!.id);

    const background = { ...importMusicXml(fixture('musicxml/no-time-signature.musicxml')), source: 'omr' as const };
    const kept = await lib.keep(background, 'Фон', { pages: [page('p1.png', [7])], scanType: 'exercise' });
    expect(kept).toMatchObject({ title: 'Фон', existing: false });
    expect(kept!.scanId).toBeTruthy();
    expect(lib.currentId()).toBe(first!.id);
    expect(session.piece()?.score).toBe(playing);
    expect(localStorage.getItem('bandura.lastComposition')).toBe(first!.id);
    expect(lib.shelf().scans.map((x) => [x.title, x.type])).toEqual([['Фон', 'exercise']]);

    // the same pages again with another type: the stored type stays (the caller tells, O12)
    const again = await lib.keep(background, 'Фон', { pages: [page('p1.png', [7])], scanType: 'composition' });
    expect(again?.scanId).toBe(kept!.scanId);
    expect(lib.shelf().scans.map((x) => x.type)).toEqual(['exercise']);
  });

  it('keep without a library → null', async () => {
    setup(false);
    expect(await lib.keep(importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')), 'X')).toBeNull();
  });

  it('keep: a failed save → null, the error in the player', async () => {
    setup();
    vi.spyOn(library, 'create').mockRejectedValueOnce(new Error('диск'));
    expect(await lib.keep(importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')), 'X')).toBeNull();
    expect(session.error()).toMatch(/^Бібліотека: не вдалося зберегти в бібліотеку: диск/);
  });
});
