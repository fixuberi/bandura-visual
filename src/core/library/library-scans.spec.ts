import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { fixture } from '../fixtures/load';
import { Fraction, importMusicXml, type Score } from '../score';
import { pagesHash } from './content/pages-hash';
import { openLibrary, type Library, type ScanEntry } from './index';
import { pickScan, siblingTitle } from './scans/rules';
import { DEFAULT_DB_NAME } from './store/database';

const MIN = 60 * 1000;

/** BV-20: scans, their compositions, the create decision table, trash cascades (L3, L6, L7), grouped reads. */
describe('Library scans (Dexie on fake-indexeddb)', () => {
  let clock: number;
  let lib: Library;
  let factory: IDBFactory;

  beforeEach(() => {
    clock = Date.UTC(2026, 11, 15, 10, 0);
    factory = new IDBFactory();
    lib = openLibrary({ indexedDB: factory, IDBKeyRange, now: () => clock });
  });
  afterEach(() => lib.close());

  const base = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
  /** n-th distinct piece of music, recognized from a scan. */
  const omr = (n: number): Score => ({
    ...base,
    source: 'omr',
    notes: base.notes.map((x, i) => (i === 0 ? { ...x, duration: Fraction.add(x.duration, Fraction.of(n)) } : x)),
  });
  const P = [page('p1.png', [1, 2, 3]), page('p2.png', [4, 5])];
  const tick = () => (clock += MIN);
  const scanOf = async (id: string) => (await lib.get(id))!.scanId!;
  const shape = (e: ScanEntry) => [e.title, e.compositions.map((c) => c.title)];

  describe('create', () => {
    it('pages, no scan yet → a new scan (type from scanType) with the pages and the composition', async () => {
      const r = await lib.create(omr(1), { title: 'Пісня', pages: P, scanType: 'exercise' });
      expect(r).toEqual({ id: expect.any(String), title: 'Пісня', existing: false, scanId: expect.any(String), addedToScan: false });
      const { scans, files, recordings } = await lib.shelf();
      expect([files, recordings]).toEqual([[], []]);
      expect(scans).toEqual([
        expect.objectContaining({ id: r.scanId, title: 'Пісня', type: 'exercise', pageCount: 2, rev: 1, deletedAt: null, createdAt: clock }),
      ]);
      expect(scans[0].compositions.map((c) => [c.id, c.scanId, c.pageCount])).toEqual([[r.id, r.scanId, 2]]);
      expect((await lib.pages(r.id)).map((p) => [p.scanId, p.index, p.fileName])).toEqual([
        [r.scanId, 0, 'p1.png'],
        [r.scanId, 1, 'p2.png'],
      ]);
    });

    it('pages of a known scan → a new composition under it; sibling titles « (2)», « (3)»; scanType ignored; scan rev bumps', async () => {
      const a = await lib.create(omr(1), { title: 'Пісня', pages: P });
      tick();
      const b = await lib.create(omr(2), { title: 'Пісня', pages: P.map((p) => ({ ...p })), scanType: 'exercise' });
      tick();
      const c = await lib.create(omr(3), { title: ' Пісня ', pages: P });
      expect([b, c]).toEqual([
        { id: expect.any(String), title: 'Пісня (2)', existing: false, scanId: a.scanId, addedToScan: true },
        { id: expect.any(String), title: 'Пісня (3)', existing: false, scanId: a.scanId, addedToScan: true },
      ]);
      const [scan] = (await lib.shelf()).scans;
      expect([scan.type, scan.rev, scan.updatedAt]).toEqual(['composition', 3, clock]);
      expect(shape(scan)).toEqual(['Пісня', ['Пісня (3)', 'Пісня (2)', 'Пісня']]);
      expect((await lib.pages(c.id)).map((p) => p.fileName)).toEqual(['p1.png', 'p2.png']);
      expect((await lib.get(b.id))!.score.title).toBe('Пісня (2)');
    });

    it('different pages or another order → another scan', async () => {
      const a = await lib.create(omr(1), { pages: P });
      const b = await lib.create(omr(2), { pages: [P[1], P[0]] });
      const c = await lib.create(omr(3), { pages: [P[0]] });
      expect(new Set([a.scanId, b.scanId, c.scanId]).size).toBe(3);
      expect([b.addedToScan, c.addedToScan]).toEqual([false, false]);
    });

    it('same content anywhere → the existing entry, also when it is under a scan', async () => {
      const a = await lib.create(omr(1), { title: 'Скан', pages: P });
      expect(await lib.create(omr(1))).toEqual({ id: a.id, title: 'Скан', existing: true, scanId: a.scanId, addedToScan: false });
      expect(await lib.create(omr(1), { pages: [page('other.png', [8])] })).toEqual({ ...a, existing: true });
      const shelf = await lib.shelf();
      expect([shelf.scans.flatMap((e) => e.compositions).length, shelf.files.length]).toEqual([1, 0]);
    });

    it('L5: same content without a scan + pages of a known scan → it moves under that scan', async () => {
      const s = await lib.create(omr(1), { title: 'Скан', pages: P });
      // contentHash includes `source`: only a score of the same source can match a file
      const file = await lib.create({ ...omr(2), source: 'musicxml' }, { title: 'Файл' });
      tick();
      const r = await lib.create({ ...omr(2), source: 'musicxml' }, { pages: P });
      expect(r).toEqual({ id: file.id, title: 'Файл', existing: true, scanId: s.scanId, addedToScan: true });
      const shelf = await lib.shelf();
      expect(shelf.files).toEqual([]);
      expect(shelf.scans.map(shape)).toEqual([['Скан', ['Файл', 'Скан']]]);
      expect(shelf.scans[0].rev).toBe(2);
    });

    it('L7: pages of a scan in the trash → the scan comes back, the new composition goes under it, old ones stay trashed', async () => {
      const a = await lib.create(omr(1), { title: 'Пісня', pages: P });
      tick();
      await lib.moveToTrash(a.id); // last one → the scan goes too (L6)
      expect((await lib.trash()).scans.map(shape)).toEqual([['Пісня', ['Пісня']]]);
      tick();
      const b = await lib.create(omr(2), { title: 'Пісня', pages: P });
      expect(b).toEqual({ id: expect.any(String), title: 'Пісня', existing: false, scanId: a.scanId, addedToScan: true });
      const shelf = await lib.shelf();
      expect(shelf.scans.map(shape)).toEqual([['Пісня', ['Пісня']]]);
      expect(shelf.scans[0].deletedAt).toBeNull();
      const trash = await lib.trash();
      expect(trash.scans).toEqual([]);
      expect(trash.compositions.map((c) => [c.id, c.scanId])).toEqual([[a.id, a.scanId]]);
    });

    it('an active scan wins over a trashed one with the same pages; then the newest', () => {
      const row = (id: string, createdAt: number, deletedAt: number | null) =>
        ({ id, title: id, type: 'composition', pageCount: 1, pagesHash: 'h', createdAt, updatedAt: createdAt, deletedAt, rev: 1 }) as const;
      expect(pickScan([row('old', 1, null), row('trashed', 3, 4), row('new', 2, null)])?.id).toBe('new');
      expect(pickScan([row('a', 1, 5), row('b', 2, 6)])?.id).toBe('b');
      expect(pickScan([])).toBeUndefined();
      expect(siblingTitle('A', ['A', 'A (2)', 'B'])).toBe('A (3)');
      expect(siblingTitle('B (2)', ['A'])).toBe('B (2)');
    });

    it('OMR without pages → its own scan without pages, never matched', async () => {
      const a = await lib.create(omr(1), { title: 'Без сторінок' });
      const b = await lib.create(omr(2), { title: 'Без сторінок' });
      expect([a.scanId, b.scanId].every(Boolean)).toBe(true);
      expect(a.scanId).not.toBe(b.scanId);
      expect((await lib.shelf()).scans.map((s) => [s.title, s.pageCount])).toEqual([
        ['Без сторінок', 0],
        ['Без сторінок', 0],
      ]);
      expect(await lib.pages(a.id)).toEqual([]);
    });

    it('files and recordings get no scan', async () => {
      const f = await lib.create({ ...omr(1), source: 'musicxml' });
      const r = await lib.create({ ...omr(2), source: 'recording' }, { recording: { fileName: 'a.wav', sampleRate: 48000, duration: 3 } });
      expect([f.scanId, r.scanId, f.addedToScan]).toEqual([null, null, false]);
    });
  });

  describe('trash', () => {
    async function twoUnderOneScan() {
      const a = await lib.create(omr(1), { title: 'A', pages: P });
      tick();
      const b = await lib.create(omr(2), { title: 'B', pages: P });
      return { a, b, scanId: a.scanId! };
    }
    const scanRev = async (view: 'shelf' | 'trash' = 'shelf') => (await lib[view]()).scans[0].rev;

    it('L3: one composition of a scan alone; L6: the last one takes the scan; restoreScan brings back only that one', async () => {
      const { a, b } = await twoUnderOneScan();
      tick();
      await lib.moveToTrash(a.id);
      let shelf = await lib.shelf();
      expect(shelf.scans.map(shape)).toEqual([['A', ['B']]]);
      expect(shelf.scans[0].rev).toBe(3); // created, B added, A removed
      expect((await lib.trash()).compositions.map((c) => c.title)).toEqual(['A']);

      tick();
      await lib.moveToTrash(b.id);
      expect((await lib.shelf()).scans).toEqual([]);
      const trash = await lib.trash();
      expect(trash.scans.map(shape)).toEqual([['A', ['B']]]);
      expect(trash.scans[0]).toMatchObject({ deletedAt: clock, rev: 4 });
      expect(trash.compositions.map((c) => c.title)).toEqual(['A']);

      tick();
      await lib.restoreScan(trash.scans[0].id);
      shelf = await lib.shelf();
      expect(shelf.scans.map(shape)).toEqual([['A', ['B']]]);
      expect(shelf.scans[0]).toMatchObject({ deletedAt: null, rev: 5, updatedAt: clock });
      expect((await lib.trash()).compositions.map((c) => c.title)).toEqual(['A']);
      expect((await lib.get(b.id))!.deletedAt).toBeNull();
    });

    it('scanToTrash: the scan with its active compositions; those trashed earlier stay alone', async () => {
      const { a, b, scanId } = await twoUnderOneScan();
      tick();
      const c = await lib.create(omr(3), { title: 'C', pages: P });
      tick();
      await lib.moveToTrash(a.id);
      tick();
      await lib.scanToTrash(scanId);
      const trash = await lib.trash();
      expect(trash.scans.map(shape)).toEqual([['A', ['C', 'B']]]);
      expect(trash.scans[0].compositions.every((x) => x.deletedAt === clock)).toBe(true);
      expect(trash.compositions.map((x) => x.id)).toEqual([a.id]);

      await lib.restoreScan(scanId);
      expect((await lib.shelf()).scans.map(shape)).toEqual([['A', ['C', 'B']]]);
      expect((await lib.trash()).compositions.map((x) => x.id)).toEqual([a.id]);
      expect([(await lib.get(b.id))!.deletedAt, (await lib.get(c.id))!.deletedAt]).toEqual([null, null]);
    });

    it('restoring one composition of a trashed scan restores the scan; its siblings become trashed alone', async () => {
      const { a, b, scanId } = await twoUnderOneScan();
      tick();
      await lib.scanToTrash(scanId);
      tick();
      await lib.restoreFromTrash(a.id);
      expect((await lib.shelf()).scans.map(shape)).toEqual([['A', ['A']]]);
      const trash = await lib.trash();
      expect(trash.scans).toEqual([]);
      expect(trash.compositions.map((c) => c.id)).toEqual([b.id]);
      // restoring the sibling later is a plain restore under the active scan
      await lib.restoreFromTrash(b.id);
      expect((await lib.shelf()).scans.map(shape)).toEqual([['A', ['B', 'A']]]);
    });

    it('purge: the scan stays while it has compositions; the last one takes the scan and pages along', async () => {
      const { a, b } = await twoUnderOneScan();
      await lib.moveToTrash(a.id);
      tick();
      await lib.purge(a.id);
      expect(await scanRev()).toBe(4);
      expect(await lib.pages(b.id)).toHaveLength(2);
      await lib.moveToTrash(b.id);
      await lib.purge(b.id);
      expect(await lib.shelf()).toEqual({ scans: [], files: [], recordings: [] });
      expect(await lib.trash()).toEqual({ scans: [], compositions: [] });
      expect(await rawCount(factory, ['scans', 'pages', 'compositions', 'versions'])).toEqual([0, 0, 0, 0]);
      expect((await lib.create(omr(3), { pages: P })).addedToScan).toBe(false);
    });

    it('purgeScan: scan, pages, all its compositions and their versions', async () => {
      const { a, scanId } = await twoUnderOneScan();
      const file = await lib.create({ ...omr(5), source: 'musicxml' });
      await lib.moveToTrash(a.id);
      await lib.scanToTrash(scanId);
      await lib.purgeScan(scanId);
      expect(await lib.history(a.id)).toEqual([]);
      expect(await rawCount(factory, ['scans', 'pages', 'compositions', 'versions'])).toEqual([0, 0, 1, 1]);
      expect((await lib.shelf()).files.map((c) => c.id)).toEqual([file.id]);
    });

    it('moving to the trash twice or restoring an active one changes nothing', async () => {
      const { a } = await twoUnderOneScan();
      await lib.moveToTrash(a.id);
      const before = await lib.trash();
      tick();
      await lib.moveToTrash(a.id);
      await lib.restoreFromTrash((await lib.shelf()).scans[0].compositions[0].id);
      expect(await lib.trash()).toEqual(before);
    });
  });

  describe('reads and scan edits', () => {
    it('shelf: scans, files, recordings — newest change first; a scan moves up when one of its compositions changes', async () => {
      const s = await lib.create(omr(1), { title: 'Скан', pages: P });
      tick();
      await lib.create(omr(2), { title: 'Скан 2', pages: [P[0]] });
      tick();
      await lib.create({ ...omr(3), source: 'musicxml' }, { title: 'Файл' });
      tick();
      await lib.create({ ...omr(4), source: 'midi' }, { title: 'MIDI' });
      await lib.create({ ...omr(5), source: 'recording' }, { title: 'Запис' });
      await lib.create({ ...omr(6), source: 'audio' }, { title: 'Аудіо' });
      let shelf = await lib.shelf();
      expect(shelf.scans.map((x) => x.title)).toEqual(['Скан 2', 'Скан']);
      expect(shelf.files.map((x) => x.title)).toEqual(['MIDI', 'Файл']);
      expect(shelf.recordings.map((x) => x.title).sort()).toEqual(['Аудіо', 'Запис']);

      tick();
      await lib.save(s.id, omr(9));
      shelf = await lib.shelf();
      expect(shelf.scans.map((x) => x.title)).toEqual(['Скан', 'Скан 2']);
      expect(shelf.scans[0].rev).toBe(1); // a composition edit is not a scan change
      expect(shelf.scans[0].compositions.map((c) => [c.title, c.scanId, c.pageCount])[0]).toEqual(['Скан', s.scanId, 2]);
    });

    it('renameScan / setScanType: rev+1 and updatedAt; same type is a no-op; errors', async () => {
      const { scanId } = await lib.create(omr(1), { title: 'Стара', pages: P });
      tick();
      await lib.renameScan(scanId!, '  Нова  ');
      tick();
      await lib.setScanType(scanId!, 'exercise');
      tick();
      await lib.setScanType(scanId!, 'exercise');
      const [scan] = (await lib.shelf()).scans;
      expect([scan.title, scan.type, scan.rev, scan.updatedAt]).toEqual(['Нова', 'exercise', 3, clock - MIN]);
      expect(scan.compositions[0].title).toBe('Стара');
      await expect(lib.renameScan(scanId!, ' ')).rejects.toThrow(/порожня/);
      await expect(lib.setScanType('nope', 'composition')).rejects.toThrow(/скан не знайдено/);
      await expect(lib.scanToTrash('nope')).rejects.toThrow(/скан не знайдено/);
    });

    it('pages(id) are the pages of its scan: every composition of a scan sees the same ones', async () => {
      const a = await lib.create(omr(1), { pages: P });
      const b = await lib.create(omr(2), { pages: P });
      const back = await lib.pages(b.id);
      expect(back.map((p) => [p.scanId, p.fileName])).toEqual((await lib.pages(a.id)).map((p) => [a.scanId, p.fileName]));
      expect(await scanOf(b.id)).toBe(a.scanId);
      expect(await lib.pages('missing')).toEqual([]);
    });

    it('pagesHash: per-page hashes in order; none for no pages; views hash only their bytes', async () => {
      const one = new Uint8Array([1, 2, 3]);
      const inBigger = new Uint8Array([0, 1, 2, 3, 0]).subarray(1, 4);
      expect(await pagesHash([one])).toBe(await pagesHash([inBigger]));
      expect(await pagesHash([one.buffer])).toBe(await pagesHash([one]));
      expect(await pagesHash([one, new Uint8Array([4])])).not.toBe(await pagesHash([new Uint8Array([4]), one]));
      expect(await pagesHash([])).toBeNull();
    });
  });
});

function page(fileName: string, bytes: number[]) {
  return { fileName, png: new Uint8Array(bytes), width: 100, height: 200, scale: 0.5 };
}

/** Row counts straight from IndexedDB (Dexie in dynamic mode: no schema, opens what is there). */
async function rawCount(factory: IDBFactory, tables: string[]): Promise<number[]> {
  const raw = new Dexie(DEFAULT_DB_NAME, { indexedDB: factory, IDBKeyRange });
  await raw.open();
  try {
    return await Promise.all(tables.map((t) => raw.table(t).count()));
  } finally {
    raw.close();
  }
}
