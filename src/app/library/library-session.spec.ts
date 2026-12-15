import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { openLibrary, type Library } from '../../core/library';
import { fixture } from '../../core/fixtures/load';
import { importMusicXml } from '../../core/score';
import { EditSession } from '../editing/edit-session';
import { PlayerSession } from '../session/player-session';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { LIBRARY, LibrarySession } from './library-session';
import { LibraryPanel } from './panel/library-panel';
import { formatDate, pagesLabel } from './panel/wording';

const xmlFile = (name = 'Пісня.musicxml', file = 'voice-and-bandura') => new File([fixture(`musicxml/${file}.musicxml`)], name);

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
    expect(lib.items().map((c) => [c.title, c.source])).toEqual([['Пісня', 'musicxml']]);
    expect(localStorage.getItem('bandura.lastComposition')).toBe(id);

    await lib.openFile(xmlFile('копія.musicxml'));
    expect(lib.currentId()).toBe(id);
    expect(lib.items()).toHaveLength(1);
    expect(session.piece()?.name).toBe('Пісня'); // the stored title wins
  });

  it('a piece loaded without the library (demo) has no composition id and is not saved', async () => {
    setup();
    session.load('Демо', importMusicXml(fixture('musicxml/no-time-signature.musicxml')));
    expect(lib.currentId()).toBeNull();
    expect(await library.list()).toEqual([]);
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
    expect(lib.trash().map((c) => c.id)).toEqual([id]);

    localStorage.setItem('bandura.lastComposition', 'gone');
    await lib.reopenLast();
    expect(demo).toHaveBeenCalledTimes(2);
  });

  it('renaming the playing composition renames the piece', async () => {
    setup();
    await lib.openFile(xmlFile());
    await lib.rename(lib.currentId()!, ' Нова ');
    expect(session.piece()?.name).toBe('Нова');
    expect(lib.items()[0].title).toBe('Нова');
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

  it('panel lists compositions, moves one to the trash and deletes it forever', async () => {
    setup();
    await lib.openFile(xmlFile());
    const f = TestBed.createComponent(LibraryPanel);
    const el = f.nativeElement as HTMLElement;
    const click = async (text: string) => {
      const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim().startsWith(text));
      if (!b) throw new Error(`no button «${text}»`);
      b.click();
      await f.whenStable();
      await new Promise((r) => setTimeout(r, 30)); // IndexedDB round trips
      await f.whenStable();
    };
    await f.whenStable();
    expect(el.querySelector('.list .title')?.textContent).toBe('Пісня');
    expect(el.querySelector('.meta')?.textContent).toContain('MusicXML');
    expect(el.querySelector('.current')?.textContent).toContain('Пісня');

    await click('Версії');
    expect(el.querySelectorAll('.versions li')).toHaveLength(1);
    expect(el.querySelector('.versions')?.textContent).toContain('перша версія');

    await click('У кошик');
    expect(el.querySelector('.list .title')).toBeNull();
    await click('Кошик');
    expect(el.querySelector('.list .title')?.textContent).toBe('Пісня');
    await click('Видалити назавжди');
    await click('Так');
    expect(lib.trash()).toEqual([]);
    expect(await library.list('trash')).toEqual([]);
  });

  it('opening from the list navigates to /composition', async () => {
    setup();
    await lib.openFile(xmlFile());
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const f = TestBed.createComponent(LibraryPanel);
    await f.whenStable();
    await new Promise((r) => setTimeout(r, 30));
    await f.whenStable();
    const open = [...(f.nativeElement as HTMLElement).querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Відкрити');
    open!.click();
    await new Promise((r) => setTimeout(r, 30));
    expect(navigate).toHaveBeenCalledWith(['/composition']);
  });
});

describe('library wording', () => {
  it('agrees «сторінка» with the number', () => {
    expect([1, 2, 5, 11, 21, 22, 14].map(pagesLabel)).toEqual([
      '1 сторінка',
      '2 сторінки',
      '5 сторінок',
      '11 сторінок',
      '21 сторінка',
      '22 сторінки',
      '14 сторінок',
    ]);
  });

  it('formats dates as dd.mm.yyyy hh:mm in local time', () => {
    expect(formatDate(new Date(2026, 10, 2, 9, 5).getTime())).toBe('02.11.2026 09:05');
  });
});
