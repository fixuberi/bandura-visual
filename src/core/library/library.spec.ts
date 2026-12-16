import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { fixture } from '../fixtures/load';
import { Fraction, importMusicXml, type Score } from '../score';
import { AUTO_VERSION_INTERVAL_MS, contentHash, openLibrary, type Library } from './index';

const MIN = 60 * 1000;

describe('Library (Dexie on fake-indexeddb)', () => {
  let clock: number;
  let lib: Library;
  let factory: IDBFactory;
  const open = () => openLibrary({ indexedDB: factory, IDBKeyRange, now: () => clock });

  beforeEach(() => {
    clock = Date.UTC(2026, 10, 12, 10, 0);
    factory = new IDBFactory();
    lib = open();
  });
  afterEach(() => lib.close());

  const score = (file = 'voice-and-bandura') => importMusicXml(fixture(`musicxml/${file}.musicxml`));
  /** A changed copy: one note moved by a quarter. */
  const edited = (s: Score, by = 1): Score => ({
    ...s,
    notes: s.notes.map((n, i) => (i === 0 ? { ...n, duration: Fraction.add(n.duration, Fraction.of(by)) } : n)),
  });

  it('creates a composition with its first version and reads it back', async () => {
    const s = score();
    const { id, existing } = await lib.create(s, { title: 'Пісня' });
    expect(existing).toBe(false);
    const c = (await lib.get(id))!;
    expect(c).toMatchObject({ id, title: 'Пісня', source: 'musicxml', rev: 1, deletedAt: null, scanId: null, pageCount: 0 });
    expect(c.score).toEqual({ ...s, id, title: 'Пісня' });
    const history = await lib.history(id);
    expect(history.map((v) => [v.reason, v.rev])).toEqual([['create', 1]]);
    expect((await lib.shelf()).files.map((x) => x.id)).toEqual([id]);
  });

  it('versionCount follows create, snapshot and restoreVersion; shelf() and trash() carry it', async () => {
    const { id } = await lib.create(score(), { title: 'Пісня' });
    expect((await lib.get(id))!.versionCount).toBe(1);
    clock += MIN;
    await lib.save(id, edited(score()));
    await lib.snapshot(id);
    expect((await lib.get(id))!.versionCount).toBe(2);
    expect((await lib.snapshot(id)).created).toBe(false); // same content: no new version
    const first = (await lib.history(id)).find((v) => v.reason === 'create')!;
    const restored = await lib.restoreVersion(id, first.id); // writes 'before-restore' only if the content differs from the newest version
    const n = (await lib.history(id)).length;
    expect(n).toBe(2);
    expect(restored.versionCount).toBe(n);
    expect((await lib.shelf()).files.map((x) => x.versionCount)).toEqual([n]);
    await lib.moveToTrash(id);
    expect((await lib.trash()).compositions.map((x) => x.versionCount)).toEqual([n]);
  });

  it('persists across reopening the database', async () => {
    const { id } = await lib.create(score());
    lib.close();
    lib = open();
    expect((await lib.get(id))?.score.notes.length).toBe(score().notes.length);
  });

  it('opening the same content again returns the existing entry (not when it is in the trash)', async () => {
    const a = await lib.create(score(), { title: 'Перше' });
    const b = await lib.create(score(), { title: 'Друге' }); // a fresh import: new score id, same music
    expect(b).toEqual({ id: a.id, title: 'Перше', existing: true, scanId: null, addedToScan: false });
    expect((await lib.shelf()).files).toHaveLength(1);

    await lib.moveToTrash(a.id);
    const c = await lib.create(score());
    expect(c.existing).toBe(false);
    expect(c.id).not.toBe(a.id);
  });

  it('hashes music, not id or title', async () => {
    const s = score();
    expect(await contentHash({ ...s, id: 'x', title: 'y' })).toBe(await contentHash(s));
    expect(await contentHash(edited(s))).not.toBe(await contentHash(s));
  });

  it('save: no-op on same content; rev+1 on change; auto version only after 5 min since the last one', async () => {
    const s = score();
    const { id } = await lib.create(s);
    expect(await lib.save(id, s)).toEqual({ rev: 1, changed: false, version: null });

    clock += 1 * MIN;
    const r1 = await lib.save(id, edited(s, 1));
    expect(r1).toMatchObject({ rev: 2, changed: true, version: null });

    clock += AUTO_VERSION_INTERVAL_MS - 1 * MIN; // 5 min after 'create'
    const r2 = await lib.save(id, edited(s, 2));
    expect(r2.version).toMatchObject({ reason: 'auto', rev: 3 });

    clock += 1 * MIN;
    expect((await lib.save(id, edited(s, 3))).version).toBeNull();
    expect((await lib.history(id)).map((v) => v.reason)).toEqual(['auto', 'create']);
    expect((await lib.get(id))!.score.notes[0].duration).toEqual(edited(s, 3).notes[0].duration);
  });

  it('snapshot: manual version of the stored doc, no duplicate when nothing changed', async () => {
    const s = score();
    const { id } = await lib.create(s);
    const same = await lib.snapshot(id, 'before-edit');
    expect(same.created).toBe(false);
    expect(same.version.reason).toBe('create');

    clock += MIN;
    await lib.save(id, edited(s));
    const manual = await lib.snapshot(id);
    expect(manual).toMatchObject({ created: true, version: { reason: 'manual', rev: 2 } });
    expect((await lib.snapshot(id)).created).toBe(false);
  });

  it('restoreVersion keeps the replaced state as a version and bumps rev', async () => {
    const s = score();
    const { id } = await lib.create(s);
    const [first] = await lib.history(id);
    clock += MIN;
    await lib.save(id, edited(s));

    clock += MIN;
    const restored = await lib.restoreVersion(id, first.id);
    expect(restored.rev).toBe(3);
    expect(restored.score.notes).toEqual(s.notes);
    const history = await lib.history(id);
    expect(history.map((v) => [v.reason, v.rev])).toEqual([
      ['before-restore', 2],
      ['create', 1],
    ]);
    // the edited state is recoverable
    const back = await lib.restoreVersion(id, history[0].id);
    expect(back.score.notes[0].duration).toEqual(edited(s).notes[0].duration);
    await expect(lib.restoreVersion(id, 'nope')).rejects.toThrow(/версію не знайдено/);
  });

  it('rename updates title in the row and in the document', async () => {
    const { id } = await lib.create(score(), { title: 'Старе' });
    clock += MIN;
    await lib.rename(id, '  Нове  ');
    const c = (await lib.get(id))!;
    expect([c.title, c.score.title, c.rev, c.updatedAt]).toEqual(['Нове', 'Нове', 2, clock]);
    await expect(lib.rename(id, ' ')).rejects.toThrow(/порожня/);
  });

  it('trash: move, read, restore, purge with versions and pages', async () => {
    const a = await lib.create(score('voice-and-bandura'), { title: 'A', pages: [page('a.png')] });
    clock += MIN;
    const b = await lib.create(score('grace-and-tuplets'), { title: 'B' });
    const shelf = await lib.shelf();
    expect([shelf.scans.flatMap((e) => e.compositions).map((x) => x.title), shelf.files.map((x) => x.title)]).toEqual([['A'], ['B']]);

    clock += MIN;
    await lib.moveToTrash(a.id);
    const after = await lib.shelf();
    expect([after.scans, after.files.map((x) => x.title)]).toEqual([[], ['B']]);
    const trash = await lib.trash(); // the scan's last composition took the scan along (L6)
    expect(trash.scans.flatMap((e) => e.compositions).map((x) => [x.title, x.deletedAt, x.rev])).toEqual([['A', clock, 2]]);

    await lib.restoreFromTrash(a.id);
    expect((await lib.get(a.id))!.deletedAt).toBeNull();

    await lib.moveToTrash(b.id);
    await lib.purge(b.id);
    expect(await lib.get(b.id)).toBeNull();
    expect(await lib.history(b.id)).toEqual([]);
    expect(await lib.trash()).toEqual({ scans: [], compositions: [] });
    expect(await lib.pages(a.id)).toHaveLength(1);
  });

  it('stores scan pages in order as PNG blobs', async () => {
    const pages = [page('p1.png', [1, 2, 3]), page('p2.png', [4, 5])];
    const { id } = await lib.create(score(), { pages });
    expect((await lib.get(id))!.pageCount).toBe(2);
    const back = await lib.pages(id);
    expect(back.map((p) => [p.index, p.fileName, p.width, p.height, p.scale, p.png.type])).toEqual([
      [0, 'p1.png', 100, 200, 0.5, 'image/png'],
      [1, 'p2.png', 100, 200, 0.5, 'image/png'],
    ]);
    expect([...new Uint8Array(await blobBytes(back[1].png))]).toEqual([4, 5]);
  });

  it('same content with pages: the existing entry without a scan moves under the scan of those pages (L5)', async () => {
    const a = await lib.create(score(), { title: 'Файл' });
    const b = await lib.create(score(), { title: 'Скан', pages: [page('p1.png')] });
    expect(b).toEqual({ id: a.id, title: 'Файл', existing: true, scanId: expect.any(String), addedToScan: true });
    const c = (await lib.get(a.id))!;
    expect([c.scanId, c.pageCount, c.rev]).toEqual([b.scanId, 1, 2]);
    expect((await lib.shelf()).scans.map((s) => [s.title, s.compositions.map((x) => x.id)])).toEqual([['Файл', [a.id]]]);
    // already under a scan: nothing moves again
    expect(await lib.create(score(), { pages: [page('p2.png', [7])] })).toEqual({ ...b, addedToScan: false });
  });

  it('copies page bytes (a later change to the caller buffer does not leak in)', async () => {
    const bytes = new Uint8Array([9, 9, 9, 9]);
    const view = new Uint8Array(bytes.buffer, 1, 2);
    const { id } = await lib.create(score(), { pages: [{ ...page('x.png'), png: view }] });
    bytes.fill(0);
    expect([...new Uint8Array(await blobBytes((await lib.pages(id))[0].png))]).toEqual([9, 9]);
  });

  it('rejects operations on a missing composition', async () => {
    await expect(lib.save('missing', score())).rejects.toThrow(/не знайдено/);
    await expect(lib.snapshot('missing')).rejects.toThrow(/не знайдено/);
    expect(await lib.get('missing')).toBeNull();
  });

  it('keeps the audio file reference of a transcribed recording (not the audio)', async () => {
    const recording = { fileName: 'гра.wav', path: 'C:\\Записи\\гра.wav', sampleRate: 48000, duration: 56.1 };
    const { id } = await lib.create({ ...score(), source: 'recording' }, { recording });
    expect((await lib.get(id))?.recording).toEqual(recording);
    expect((await lib.shelf()).recordings[0]).toMatchObject({ source: 'recording', recording });
    const other = await lib.create(score());
    expect((await lib.get(other.id))?.recording).toBeUndefined();
  });

  it('calibrations: append-only per instrument, the newest is active, survive reopening', async () => {
    expect(await lib.latestCalibration('my-bandura')).toBeNull();
    const cal = (hz: number) => ({
      version: 1 as const,
      instrumentId: 'my-bandura',
      sampleRate: 48000,
      grid: { hzStart: 58.59, hzStep: 11.72 },
      strings: [{ stringId: 's1', order: 1, presetHz: 59.5, hz, cents: 0, onset: 1, template: [0.6, 0.8] }],
    });
    const a = await lib.saveCalibration(cal(59.1), 'струни 1.wav');
    clock += MIN;
    const b = await lib.saveCalibration(cal(59.3), 'струни 2.wav');
    await expect(lib.saveCalibration({ ...cal(100), instrumentId: 'other' }, 'інша.wav')).rejects.toThrow('бандуру не знайдено: other');
    lib.close();
    lib = open();
    expect((await lib.calibrations('my-bandura')).map((c) => c.id)).toEqual([b.id, a.id]);
    const active = (await lib.latestCalibration('my-bandura'))!;
    expect(active).toMatchObject({ id: b.id, sourceName: 'струни 2.wav' });
    expect(active.calibration.strings[0].hz).toBe(59.3);
  });
});

function page(fileName: string, bytes = [137, 80, 78, 71]) {
  return { fileName, png: new Uint8Array(bytes), width: 100, height: 200, scale: 0.5 };
}

/** jsdom's Blob may lack arrayBuffer(); FileReader works everywhere. */
function blobBytes(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') return blob.arrayBuffer();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as ArrayBuffer);
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(blob);
  });
}
