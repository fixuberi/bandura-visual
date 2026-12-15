import Dexie from 'dexie';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { fixture } from '../../../fixtures/load';
import { Fraction, importMusicXml, scoreToJson, type Score, type ScoreSource } from '../../../score';
import { pagesHash } from '../../content/pages-hash';
import { contentHash, openLibrary, type Library } from '../../index';
import { DEFAULT_DB_NAME } from '../database';

const T0 = Date.UTC(2026, 10, 1);
const DAY = 24 * 60 * 60 * 1000;

/**
 * A library written by the app before BV-20 (Dexie version 1 or 2: pages per composition, `pageCount` on the row),
 * opened by the current code: v3 upgrade → v4 drops `scanPages` → `on('ready')` hashes the migrated scans and merges
 * those with the same pages.
 */
describe('library migration to scans (v1 / v2 → v4)', () => {
  let factory: IDBFactory;
  let lib: Library | undefined;
  const open = () => (lib = openLibrary({ indexedDB: factory, IDBKeyRange, now: () => T0 + 100 * DAY }));

  beforeEach(() => (factory = new IDBFactory()));
  afterEach(() => lib?.close());

  const base = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
  const piece = (n: number, source: ScoreSource): Score => ({
    ...base,
    source,
    notes: base.notes.map((x, i) => (i === 0 ? { ...x, duration: Fraction.add(x.duration, Fraction.of(n)) } : x)),
  });

  /** Pages A [1,2,3] [4,5]; B [9]; F and G byte-identical [6,6] [7]. */
  const PAGES = { A: [[1, 2, 3], [4, 5]], B: [[9]], F: [[6, 6], [7]], G: [[6, 6], [7]] } as Record<string, number[][]>;

  async function seed(version: 1 | 2): Promise<void> {
    const old = new Dexie(DEFAULT_DB_NAME, { indexedDB: factory, IDBKeyRange });
    old.version(1).stores({ compositions: 'id, contentHash, updatedAt', versions: 'id, compositionId', scanPages: '[compositionId+index], compositionId' });
    if (version === 2) old.version(2).stores({ calibrations: 'id, instrumentId, createdAt' });
    await old.open();
    const add = async (id: string, n: number, source: ScoreSource, day: number, deleted: number | null, extra: object = {}) => {
      const pages = PAGES[id] ?? [];
      const s = piece(n, source);
      const t = T0 + day * DAY;
      await old.table('compositions').add({
        id,
        title: `Твір ${id}`,
        source,
        doc: scoreToJson({ ...s, id, title: `Твір ${id}` }),
        createdAt: t,
        updatedAt: t,
        deletedAt: deleted === null ? null : T0 + deleted * DAY,
        rev: 1,
        contentHash: await contentHash(s),
        pageCount: pages.length,
        lastVersionAt: t,
        ...extra,
      });
      await old.table('versions').add({ id: `v-${id}`, compositionId: id, rev: 1, doc: scoreToJson({ ...s, id, title: `Твір ${id}` }), contentHash: await contentHash(s), createdAt: t, reason: 'create' });
      await old.table('scanPages').bulkAdd(
        pages.map((bytes, index) => ({ compositionId: id, index, fileName: `${id}${index + 1}.png`, png: new Uint8Array(bytes).buffer, width: 10 + index, height: 20, scale: 0.5 })),
      );
    };
    await add('A', 1, 'omr', 1, null); // scan with pages
    await add('B', 2, 'omr', 2, 30); // scan with pages, in the trash
    await add('C', 3, 'omr', 3, null); // OMR without pages
    await add('D', 4, 'musicxml', 4, null); // file
    await add('E', 5, 'recording', 5, null, { recording: { fileName: 'гра.wav', sampleRate: 48000, duration: 12 } });
    await add('F', 6, 'omr', 6, 40); // same pages as G; older, trashed
    await add('G', 7, 'omr', 7, null); // same pages as F; newer, active
    old.close();
  }

  for (const version of [1, 2] as const) {
    it(`v${version} → v4: every scanned composition becomes a scan, pages move, equal pages merge`, async () => {
      await seed(version);
      open();
      const shelf = await lib!.shelf();
      expect(shelf.scans.map((s) => [s.id, s.title, s.type, s.pageCount, s.compositions.map((c) => c.id)])).toEqual([
        ['F', 'Твір F', 'composition', 2, ['G']], // kept the oldest; active because G was
        ['C', 'Твір C', 'composition', 0, ['C']],
        ['A', 'Твір A', 'composition', 2, ['A']],
      ]);
      expect(shelf.files.map((c) => [c.id, c.scanId, c.pageCount])).toEqual([['D', null, 0]]);
      expect(shelf.recordings.map((c) => [c.id, c.recording?.fileName])).toEqual([['E', 'гра.wav']]);

      const trash = await lib!.trash();
      expect(trash.scans.map((s) => [s.id, s.deletedAt, s.compositions.map((c) => c.id)])).toEqual([['B', T0 + 30 * DAY, ['B']]]);
      expect(trash.compositions.map((c) => [c.id, c.scanId])).toEqual([['F', 'F']]); // trashed alone now: its scan is active

      // bytes are equal after the copy; G sees F's pages
      expect(await pageBytes(lib!, 'A')).toEqual(PAGES['A']);
      expect(await pageBytes(lib!, 'B')).toEqual(PAGES['B']);
      expect(await pageBytes(lib!, 'G')).toEqual(PAGES['F']);
      expect((await lib!.pages('A')).map((p) => [p.scanId, p.index, p.fileName, p.width])).toEqual([
        ['A', 0, 'A1.png', 10],
        ['A', 1, 'A2.png', 11],
      ]);
      expect((await lib!.get('B'))!.score.notes).toEqual(piece(2, 'omr').notes);
      expect((await lib!.history('A')).map((v) => v.id)).toEqual(['v-A']);

      // calibrations exist (v1 had none)
      await lib!.saveCalibration(
        { version: 1, instrumentId: 'i', sampleRate: 48000, grid: { hzStart: 1, hzStep: 1 }, strings: [] },
        'x.wav',
      );
      expect(await lib!.calibrations('i')).toHaveLength(1);

      lib!.close();
      const raw = await dump(factory);
      expect(raw.tables).toEqual(['calibrations', 'compositions', 'pages', 'scans', 'versions']);
      const scans = byId(raw.rows['scans']);
      expect(scans['A']).toEqual({
        id: 'A',
        title: 'Твір A',
        type: 'composition',
        pageCount: 2,
        pagesHash: await pagesHash(PAGES['A'].map((b) => new Uint8Array(b))),
        createdAt: T0 + DAY,
        updatedAt: T0 + DAY,
        deletedAt: null,
        rev: 1,
      });
      expect(scans['C']['pagesHash']).toBeNull();
      expect(scans['F']).toMatchObject({ deletedAt: null, updatedAt: T0 + 7 * DAY, rev: 2 });
      expect(Object.keys(scans).sort()).toEqual(['A', 'B', 'C', 'F']);
      const comps = byId(raw.rows['compositions']);
      expect(Object.values(comps).every((c) => !('pageCount' in c))).toBe(true);
      expect(Object.values(comps).map((c) => [c['id'], c['scanId'], c['trashedWith'], c['rev']])).toEqual([
        ['A', 'A', null, 1],
        ['B', 'B', 'scan', 1],
        ['C', 'C', null, 1],
        ['D', null, null, 1],
        ['E', null, null, 1],
        ['F', 'F', null, 2],
        ['G', 'F', null, 2],
      ]);
      expect(raw.rows['pages'].map((p) => `${p['scanId']}${p['index']}`)).toEqual(['A0', 'A1', 'B0', 'F0', 'F1']);

      // reopening changes nothing
      open();
      await lib!.shelf();
      lib!.close();
      expect(await dump(factory)).toEqual(raw);
    });
  }

  it('after the migration the same pages join the migrated scan', async () => {
    await seed(2);
    open();
    const r = await lib!.create(piece(20, 'omr'), { title: 'Твір A', pages: PAGES['A'].map((b, i) => ({ fileName: `${i}.png`, png: new Uint8Array(b), width: 1, height: 1, scale: 1 })) });
    expect(r).toMatchObject({ existing: false, scanId: 'A', addedToScan: true, title: 'Твір A (2)' });
  });

  it('a new database needs no migration', async () => {
    open();
    expect(await lib!.shelf()).toEqual({ scans: [], files: [], recordings: [] });
    lib!.close();
    expect((await dump(factory)).tables).toEqual(['calibrations', 'compositions', 'pages', 'scans', 'versions']);
  });
});

async function pageBytes(lib: Library, id: string): Promise<number[][]> {
  return Promise.all((await lib.pages(id)).map(async (p) => [...new Uint8Array(await blobBytes(p.png))]));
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

type Row = Record<string, any>;

/** Everything in the database, read without a schema (Dexie dynamic mode). */
async function dump(factory: IDBFactory): Promise<{ tables: string[]; rows: Record<string, Row[]> }> {
  const raw = new Dexie(DEFAULT_DB_NAME, { indexedDB: factory, IDBKeyRange });
  await raw.open();
  try {
    const tables = raw.tables.map((t) => t.name).sort();
    const rows: Record<string, Row[]> = {};
    for (const t of tables) rows[t] = await raw.table(t).toArray();
    return { tables, rows };
  } finally {
    raw.close();
  }
}

function byId(rows: Row[]): Record<string, Row> {
  return Object.fromEntries(rows.map((r) => [r['id'], r]));
}
