/**
 * core/library — where compositions live and how they don't get lost. Local-first (D15): IndexedDB via Dexie in the
 * renderer; the cloud (Supabase, M2a/M2b) will sync the same rows later (`rev`, `deletedAt`, append-only versions).
 *
 * Rows: a scan (pages + type, BV-20) ← compositions recognized from it (`scanId`); files and recordings have no scan.
 * Every operation below is one Dexie transaction; hashes are computed before it starts.
 *
 *   create(score, {pages, scanType})   contentHash (content/content-hash.ts) + pagesHash (content/pages-hash.ts), then:
 *                           ├─ an active composition with that content → it (`existing`); without a scan and with pages it
 *                           │  moves under the scan of those pages (L5, `addedToScan`)
 *                           ├─ pages of a known scan (scans/rules.ts pickScan) → a new composition under it, title
 *                           │  « (2)» among its siblings; a trashed scan comes back first, its old compositions stay (L7)
 *                           ├─ pages, unknown → new scan (+ pages) + composition;  OMR without pages → scan without pages
 *                           └─ else a composition without a scan. Always rev 1 + version 'create'
 *   save(id, score)         autosave of the current doc: same hash → no-op; else rev+1, and a version 'auto' only if
 *                           the newest version is ≥ 5 min old (versions/policy.ts)
 *   snapshot(id, reason)    version of the stored doc ('manual' = «Зберегти версію», 'before-edit' = M3a before the
 *                           first edit after opening); if the newest version already has this content, returns it
 *   restoreVersion(id, v)   snapshot 'before-restore' first, then the version's doc becomes current (rev+1)
 *   rename                  rev+1 (title lives in the row and in the doc)
 *   moveToTrash(id)         rev+1; the last active composition of a scan takes the scan along (L6, `trashedWith: 'scan'`)
 *   restoreFromTrash(id)    rev+1; a trashed scan comes back with it, the siblings that went with it stay trashed alone
 *   purge(id)               the row and its versions; the scan's last composition takes the scan and pages along (L3)
 *   renameScan / setScanType          scan rev+1
 *   scanToTrash / restoreScan         the scan with its active compositions / with those that went with it
 *   purgeScan               scan, pages, all its compositions and their versions
 *   Any change of a scan's composition set bumps the scan's rev and updatedAt.
 *   shelf(), trash()        grouped reads for the library page (views/groups.ts)
 *   get(id), history(id), pages(id)   reads; pages are the composition's scan's
 *   Recordings keep only a reference to their audio file (`create(score, {recording})` → CompositionInfo.recording).
 *
 * Banduras (BV-30) — rows of core/instrument `InstrumentDef`; which one plays is the settings row `activeInstrumentId`:
 *   instruments()           not deleted, oldest first
 *   saveInstrument(def)     `checkInstrument` first; new id → rev 1; known → rev+1 (createdAt, activeCalibrationId kept);
 *                           a deleted id → error
 *   activeInstrument()      { def, calibration } in one read: the settings id → its row; missing / deleted → the oldest
 *                           bandura; none → null. Calibration = the row's `activeCalibrationId` if set and not deleted,
 *                           else its newest (instruments/rules.ts pickCalibration)
 *   setActiveInstrument(id) an unknown / deleted id → error; same id → no-op; else the settings row rev+1
 *   saveCalibration         string calibration (F15), append-only, rev 1; an unknown / deleted instrument → error. It
 *                           becomes the active one (a pinned `activeCalibrationId` is cleared, instrument rev+1)
 *   latestCalibration / calibrations   newest first, deleted rows skipped
 *   banduras()              BV-34: { activeId (same fallback as activeInstrument), items: {def, current, history}[] } in one
 *                           read; live banduras oldest first, history newest first
 *   renameInstrument(id, n) trim; empty / unknown / deleted → error; same name → no-op; else rev+1
 *   deleteInstrument(id)    soft delete of the row and its calibrations (rev+1 each); the last bandura → error; the settings
 *                           row is not touched (readers fall back to the oldest)
 *   setActiveCalibration(i, c)  pins `activeCalibrationId` (rev+1); same → no-op; unknown / deleted / other's → error; a calibration
 *                           that does not fit the bandura any more (W12) → error
 *   saveBandura(def, c, n)  BV-14 wizard (X5): def + calibration in ONE transaction. `checkInstrument` first; `c.instrumentId` ≠
 *                           `def.id` → error, nothing written. New id → rev 1; live id → row replaced, rev+1 (createdAt kept);
 *                           deleted id → error. The calibration is appended and plays (the pin is cleared in the same write).
 *                           Returns { instrument, calibration } infos.
 *   Fit (W12, instruments/rules.ts calibrationFits): a calibration fits while every stored string's `presetHz` is within ±50
 *                           cents of the bandura's current `referenceHz`. `banduras()` history items carry `fits`; the UI marks
 *                           the others «інший стрій». `pickCalibration` does NOT skip non-fitting rows: a saved bandura always
 *                           makes a fitting calibration the newest, and skipping would silently uncalibrate banduras whose
 *                           def was saved by `saveInstrument` without a new calibration.
 *
 * Opening (store/database.ts): Dexie versions 1–6; 3 turns every scanned composition into a scan
 * (store/migration/v3-scans.ts); 5 adds `instruments` / `settings` and seeds «Моя бандура» once — upgrade for an old
 * database, `on('populate')` for a new one, never "when empty" (store/migration/v5-instruments.ts); 6 sets every
 * bandura's `referenceHz` to ET + transposition + its offset (core/instrument `normalizeReferences`, BV-16 T2b): moved
 * rows rev+1, calibrations untouched, `calibrationFits` judges them (store/migration/v6-references.ts). Every open first
 * hashes migrated scans and merges equal ones (store/migration/backfill-scans.ts, `on('ready')` — queries wait for it).
 * Score ⇄ stored doc: core/score `scoreToJson` / `scoreFromJson` (schemaVersion 1).
 * Folders: model/ — rows and returned types; store/ — Dexie schema and migrations; content/ — what "same content" and
 * "same pages" mean; scans/ — which scan pages join, sibling titles; instruments/ — which bandura and calibration
 * play, the stored def shape; views/ — grouping for the reads;
 * versions/ — when a version is written.
 */
import { scoreFromJson, scoreToJson, type Score } from '../score';
import { contentHash } from './content/content-hash';
import { pagesHash } from './content/pages-hash';
import { checkInstrument, type InstrumentDef } from '../instrument';
import type { RecordingCalibration } from '../recognition/recording';
import { activeCalibrations, activeInstruments, calibrationFits, instrumentInfo, newInstrumentRow, pickCalibration, storedDef } from './instruments/rules';
import type {
  ActiveInstrument,
  BanduraState,
  Banduras,
  CalibrationInfo,
  CalibrationRow,
  Composition,
  CompositionInfo,
  CompositionRow,
  CreateResult,
  HistoryCalibration,
  InstrumentInfo,
  InstrumentRow,
  RecordingRef,
  SavedBandura,
  SaveResult,
  ScanPage,
  ScanPageInput,
  ScanRow,
  ScanType,
  Shelf,
  SnapshotResult,
  StoredCalibration,
  Trash,
  VersionInfo,
  VersionReason,
  VersionRow,
} from './model/records';
import { pickScan, siblingTitle } from './scans/rules';
import { openDb, type DbOptions } from './store/database';
import { compositionInfo, shelfOf, trashOf } from './views/groups';
import { needsAutoVersion } from './versions/policy';

export type {
  ActiveInstrument,
  BanduraState,
  Banduras,
  CalibrationInfo,
  Composition,
  CompositionInfo,
  CreateResult,
  HistoryCalibration,
  InstrumentInfo,
  RecordingRef,
  SavedBandura,
  SaveResult,
  ScanEntry,
  ScanInfo,
  ScanPage,
  ScanPageInput,
  ScanType,
  Shelf,
  SnapshotResult,
  StoredCalibration,
  Trash,
  VersionInfo,
  VersionReason,
} from './model/records';
export { AUTO_VERSION_INTERVAL_MS } from './versions/policy';
export { contentHash } from './content/content-hash';
export { calibrationFits } from './instruments/rules';

export interface CreateOptions {
  readonly title?: string;
  /** Scan pages in order; they make (or find) the composition's scan. */
  readonly pages?: readonly ScanPageInput[];
  /** Type of a NEW scan (default 'composition'); ignored when the pages belong to a known scan. */
  readonly scanType?: ScanType;
  readonly recording?: RecordingRef;
}

export interface Library {
  /** The active library grouped: scans with their compositions, files, recordings. */
  shelf(): Promise<Shelf>;
  /** Trashed scans with the compositions that went with them, and compositions trashed alone. */
  trash(): Promise<Trash>;
  get(id: string): Promise<Composition | null>;
  /** Saves a new composition (with its first version, and its scan), or finds the same content already saved. */
  create(score: Score, opts?: CreateOptions): Promise<CreateResult>;
  /** Autosave of the current document. */
  save(id: string, score: Score): Promise<SaveResult>;
  /** Writes the stored document as a version. */
  snapshot(id: string, reason?: VersionReason): Promise<SnapshotResult>;
  /** Newest first. */
  history(id: string): Promise<VersionInfo[]>;
  /** Makes a version current again; the state it replaces is kept as a version. */
  restoreVersion(id: string, versionId: string): Promise<Composition>;
  rename(id: string, title: string): Promise<void>;
  /** The last active composition of a scan takes the scan along (L6). */
  moveToTrash(id: string): Promise<void>;
  /** A trashed scan comes back with it. */
  restoreFromTrash(id: string): Promise<void>;
  /** Deletes forever, with versions; the scan's last composition takes the scan and its pages along. */
  purge(id: string): Promise<void>;
  /** Pages of the composition's scan in order (empty for files and recordings). */
  pages(id: string): Promise<ScanPage[]>;
  renameScan(scanId: string, title: string): Promise<void>;
  setScanType(scanId: string, type: ScanType): Promise<void>;
  /** The scan and its active compositions. */
  scanToTrash(scanId: string): Promise<void>;
  /** The scan and the compositions that went to the trash with it. */
  restoreScan(scanId: string): Promise<void>;
  /** Deletes forever: the scan, its pages, all its compositions and their versions. */
  purgeScan(scanId: string): Promise<void>;
  /** Keeps a new calibration; it becomes the instrument's active one. Rejects an unknown or deleted instrument. */
  saveCalibration(calibration: RecordingCalibration, sourceName: string): Promise<CalibrationInfo>;
  /** The newest not deleted calibration of the instrument, or null (what plays: `activeInstrument().calibration`). */
  latestCalibration(instrumentId: string): Promise<StoredCalibration | null>;
  /** Not deleted, newest first. */
  calibrations(instrumentId: string): Promise<CalibrationInfo[]>;
  /** Banduras, not deleted, oldest first. */
  instruments(): Promise<InstrumentInfo[]>;
  /** Creates or updates a bandura (`checkInstrument` first). Rejects a deleted id. */
  saveInstrument(def: InstrumentDef): Promise<InstrumentInfo>;
  /**
   * Wizard save (X5), one transaction: the def (`checkInstrument`; new id → rev 1, known → rev+1, deleted → error) and its
   * calibration, which becomes the current one (a pin is cleared). `calibration.instrumentId` ≠ `def.id` → error, nothing written.
   */
  saveBandura(def: InstrumentDef, calibration: RecordingCalibration, sourceName: string): Promise<SavedBandura>;
  /** The bandura that plays and its calibration; falls back to the oldest bandura; null = no banduras. */
  activeInstrument(): Promise<ActiveInstrument | null>;
  /** Rejects an unknown or deleted bandura. */
  setActiveInstrument(id: string): Promise<void>;
  /** All banduras with their calibrations and the active id, in one read (same active fallback as `activeInstrument`). */
  banduras(): Promise<Banduras>;
  /** Trims; empty → error; unknown or deleted → error; same name → no-op. */
  renameInstrument(id: string, name: string): Promise<void>;
  /** Soft delete with its calibrations; unknown / deleted / the last bandura → error. The active setting is not rewritten. */
  deleteInstrument(id: string): Promise<void>;
  /** Pins a calibration of that bandura as the playing one; already pinned → no-op; unknown / deleted / foreign / not fitting (W12) → error. */
  setActiveCalibration(instrumentId: string, calibrationId: string): Promise<void>;
  close(): void;
}

export interface LibraryOptions extends DbOptions {
  /** Clock (tests). */
  readonly now?: () => number;
}

export const UNTITLED = 'Без назви';

export function openLibrary(opts: LibraryOptions = {}): Library {
  const now = opts.now ?? Date.now;
  const db = openDb(opts, now);
  const uuid = () => globalThis.crypto.randomUUID();
  const rw = <T>(work: () => Promise<T>) => db.dexie.transaction('rw', [db.scans, db.compositions, db.versions, db.pages], work);
  const read = <T>(work: () => Promise<T>) => db.dexie.transaction('r', [db.scans, db.compositions, db.versions], work);

  async function row(id: string): Promise<CompositionRow> {
    const r = await db.compositions.get(id);
    if (!r) throw new Error(`композицію не знайдено: ${id}`);
    return r;
  }

  async function scanRow(id: string): Promise<ScanRow> {
    const s = await db.scans.get(id);
    if (!s) throw new Error(`скан не знайдено: ${id}`);
    return s;
  }

  /** Versions per composition: one pass over the compositionId index keys, no documents loaded. Inside a transaction. */
  async function versionCounts(): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    await db.versions.orderBy('compositionId').eachKey((k) => void counts.set(k as string, (counts.get(k as string) ?? 0) + 1));
    return counts;
  }

  const countVersions = (id: string) => db.versions.where('compositionId').equals(id).count();

  const ofScan = (scanId: string) => db.compositions.where('scanId').equals(scanId).toArray();

  async function newestVersion(id: string): Promise<VersionRow | undefined> {
    return (await versionsOf(id))[0];
  }

  async function versionsOf(id: string): Promise<VersionRow[]> {
    const all = await db.versions.where('compositionId').equals(id).toArray();
    return all.sort((a, b) => b.createdAt - a.createdAt || b.rev - a.rev);
  }

  async function addVersion(r: CompositionRow, reason: VersionReason, at: number): Promise<VersionRow> {
    const v: VersionRow = { id: uuid(), compositionId: r.id, rev: r.rev, doc: r.doc, contentHash: r.contentHash, createdAt: at, reason };
    await db.versions.add(v);
    await db.compositions.update(r.id, { lastVersionAt: at });
    return v;
  }

  /** Inside a transaction. */
  async function snapshotRow(r: CompositionRow, reason: VersionReason): Promise<SnapshotResult> {
    const latest = await newestVersion(r.id);
    if (latest && latest.contentHash === r.contentHash) return { version: versionInfo(latest), created: false };
    return { version: versionInfo(await addVersion(r, reason, now())), created: true };
  }

  async function putPages(scanId: string, pages: readonly ScanPageInput[]): Promise<void> {
    await db.pages.bulkPut(
      pages.map((p, index) => ({
        scanId,
        index,
        fileName: p.fileName,
        png: ownBytes(p.png),
        width: p.width,
        height: p.height,
        scale: p.scale,
      })),
    );
  }

  /** rev+1 and updatedAt = now, on top of `change`. */
  async function touch(id: string, change: Partial<CompositionRow>): Promise<void> {
    const r = await row(id);
    await db.compositions.update(id, { ...change, rev: r.rev + 1, updatedAt: now() });
  }

  async function touchScan(id: string, change: Partial<ScanRow> = {}): Promise<void> {
    const s = await scanRow(id);
    await db.scans.update(id, { ...change, rev: s.rev + 1, updatedAt: now() });
  }

  /**
   * The scan these pages belong to: a known one (a trashed one is restored, its compositions stay trashed alone — L7),
   * or a new one; OMR without pages → a new scan without pages. Inside a transaction.
   */
  async function scanFor(hash: string | null, pages: readonly ScanPageInput[], title: string, type: ScanType, t: number): Promise<{ scan: ScanRow; known: boolean }> {
    const found = hash ? pickScan(await db.scans.where('pagesHash').equals(hash).toArray()) : undefined;
    if (found) {
      if (found.deletedAt !== null) {
        for (const c of await ofScan(found.id)) if (c.trashedWith === 'scan') await touch(c.id, { trashedWith: null });
      }
      await touchScan(found.id, { deletedAt: null });
      return { scan: await scanRow(found.id), known: true };
    }
    const scan: ScanRow = { id: uuid(), title, type, pageCount: pages.length, pagesHash: hash, createdAt: t, updatedAt: t, deletedAt: null, rev: 1 };
    await db.scans.add(scan);
    await putPages(scan.id, pages);
    return { scan, known: false };
  }

  /** Not deleted, newest first. */
  async function calibrationRows(instrumentId: string): Promise<CalibrationRow[]> {
    return activeCalibrations(await db.calibrations.where('instrumentId').equals(instrumentId).toArray());
  }

  /** Appends a calibration row (rev 1) for a bandura. Inside a transaction over `calibrations`. */
  async function addCalibration(instrumentId: string, calibration: RecordingCalibration, sourceName: string, t: number): Promise<CalibrationRow> {
    const row: CalibrationRow = { id: uuid(), instrumentId, createdAt: t, sourceName, calibration, rev: 1, deletedAt: null };
    await db.calibrations.add(row);
    return row;
  }

  /** A bandura that is there and not deleted. Inside a transaction. */
  async function liveInstrument(id: string): Promise<InstrumentRow> {
    const r = await db.instruments.get(id);
    if (!r || r.deletedAt !== null) throw new Error(`бандуру не знайдено: ${id}`);
    return r;
  }

  /** The bandura that plays: the settings id if live, else the oldest live one; none → undefined. Inside a transaction. */
  async function activeRow(): Promise<InstrumentRow | undefined> {
    const id = (await db.settings.get('activeInstrumentId'))?.value;
    const chosen = id === undefined ? undefined : await db.instruments.get(id);
    return chosen && chosen.deletedAt === null ? chosen : activeInstruments(await db.instruments.toArray())[0];
  }

  return {
    shelf() {
      return read(async () => shelfOf(await db.scans.toArray(), await db.compositions.toArray(), await versionCounts()));
    },

    trash() {
      return read(async () => trashOf(await db.scans.toArray(), await db.compositions.toArray(), await versionCounts()));
    },

    get(id) {
      return read(async () => {
        const r = await db.compositions.get(id);
        return r ? composition(r, r.scanId ? await db.scans.get(r.scanId) : undefined, await countVersions(id)) : null;
      });
    },

    async create(score, opts = {}) {
      const hash = await contentHash(score);
      const pages = opts.pages ?? [];
      const pagesKey = await pagesHash(pages.map((p) => p.png));
      return rw(async (): Promise<CreateResult> => {
        const t = now();
        const same = (await db.compositions.where('contentHash').equals(hash).toArray()).find((r) => r.deletedAt === null);
        if (same) {
          if (same.scanId !== null || !pages.length) return { id: same.id, title: same.title, existing: true, scanId: same.scanId, addedToScan: false };
          const { scan } = await scanFor(pagesKey, pages, same.title, opts.scanType ?? 'composition', t);
          await touch(same.id, { scanId: scan.id });
          return { id: same.id, title: same.title, existing: true, scanId: scan.id, addedToScan: true };
        }

        const id = uuid();
        let title = (opts.title ?? score.title).trim() || UNTITLED;
        let scanId: string | null = null;
        let addedToScan = false;
        if (pages.length || score.source === 'omr') {
          const { scan, known } = await scanFor(pagesKey, pages, title, opts.scanType ?? 'composition', t);
          if (known) title = siblingTitle(title, (await ofScan(scan.id)).filter((c) => c.deletedAt === null).map((c) => c.title));
          scanId = scan.id;
          addedToScan = known;
        }
        const r: CompositionRow = {
          id,
          title,
          source: score.source,
          doc: scoreToJson({ ...score, id, title }),
          createdAt: t,
          updatedAt: t,
          deletedAt: null,
          rev: 1,
          contentHash: hash,
          scanId,
          trashedWith: null,
          lastVersionAt: t,
          ...(opts.recording ? { recording: { ...opts.recording } } : {}),
        };
        await db.compositions.add(r);
        await addVersion(r, 'create', t);
        return { id, title, existing: false, scanId, addedToScan };
      });
    },

    async save(id, score) {
      const hash = await contentHash(score);
      return rw(async () => {
        const r = await row(id);
        if (r.contentHash === hash) return { rev: r.rev, changed: false, version: null };
        const t = now();
        const next: CompositionRow = { ...r, doc: scoreToJson({ ...score, id, title: r.title }), contentHash: hash, rev: r.rev + 1, updatedAt: t };
        await db.compositions.put(next);
        const version = needsAutoVersion(r.lastVersionAt, t) ? versionInfo(await addVersion(next, 'auto', t)) : null;
        return { rev: next.rev, changed: true, version };
      });
    },

    snapshot(id, reason = 'manual') {
      return rw(async () => snapshotRow(await row(id), reason));
    },

    async history(id) {
      return (await versionsOf(id)).map(versionInfo);
    },

    restoreVersion(id, versionId) {
      return rw(async () => {
        const r = await row(id);
        const v = await db.versions.get(versionId);
        if (!v || v.compositionId !== id) throw new Error(`версію не знайдено: ${versionId}`);
        await snapshotRow(r, 'before-restore');
        const scan = r.scanId ? await db.scans.get(r.scanId) : undefined;
        if (v.contentHash === r.contentHash) return composition(await row(id), scan, await countVersions(id));
        const next: CompositionRow = {
          ...(await row(id)),
          doc: { ...v.doc, id, title: r.title },
          contentHash: v.contentHash,
          rev: r.rev + 1,
          updatedAt: now(),
        };
        await db.compositions.put(next);
        return composition(next, scan, await countVersions(id));
      });
    },

    rename(id, title) {
      const clean = title.trim();
      if (!clean) return Promise.reject(new Error('назва порожня'));
      return rw(async () => {
        const r = await row(id);
        await touch(id, { title: clean, doc: { ...r.doc, title: clean } });
      });
    },

    moveToTrash(id) {
      return rw(async () => {
        const r = await row(id);
        if (r.deletedAt !== null) return;
        const t = now();
        if (r.scanId) {
          const siblings = (await ofScan(r.scanId)).filter((c) => c.id !== id && c.deletedAt === null);
          if (!siblings.length) {
            await touchScan(r.scanId, { deletedAt: t });
            return touch(id, { deletedAt: t, trashedWith: 'scan' });
          }
          await touchScan(r.scanId);
        }
        await touch(id, { deletedAt: t, trashedWith: null });
      });
    },

    restoreFromTrash(id) {
      return rw(async () => {
        const r = await row(id);
        if (r.deletedAt === null) return;
        if (r.scanId) {
          const scan = await scanRow(r.scanId);
          if (scan.deletedAt !== null) {
            for (const c of await ofScan(scan.id)) if (c.id !== id && c.trashedWith === 'scan') await touch(c.id, { trashedWith: null });
          }
          await touchScan(scan.id, { deletedAt: null });
        }
        await touch(id, { deletedAt: null, trashedWith: null });
      });
    },

    purge(id) {
      return rw(async () => {
        const r = await db.compositions.get(id);
        await db.versions.where('compositionId').equals(id).delete();
        await db.compositions.delete(id);
        if (!r?.scanId) return;
        if ((await ofScan(r.scanId)).length) return touchScan(r.scanId);
        await db.pages.where('scanId').equals(r.scanId).delete();
        await db.scans.delete(r.scanId);
      });
    },

    pages(id) {
      return db.dexie.transaction('r', [db.compositions, db.pages], async () => {
        const scanId = (await db.compositions.get(id))?.scanId;
        if (!scanId) return [];
        const rows = await db.pages.where('scanId').equals(scanId).sortBy('index');
        return rows.map(({ png, ...p }) => ({ ...p, png: new Blob([png], { type: 'image/png' }) }));
      });
    },

    renameScan(scanId, title) {
      const clean = title.trim();
      if (!clean) return Promise.reject(new Error('назва порожня'));
      return rw(() => touchScan(scanId, { title: clean }));
    },

    setScanType(scanId, type) {
      return rw(async () => {
        if ((await scanRow(scanId)).type !== type) await touchScan(scanId, { type });
      });
    },

    scanToTrash(scanId) {
      return rw(async () => {
        if ((await scanRow(scanId)).deletedAt !== null) return;
        const t = now();
        for (const c of await ofScan(scanId)) if (c.deletedAt === null) await touch(c.id, { deletedAt: t, trashedWith: 'scan' });
        await touchScan(scanId, { deletedAt: t });
      });
    },

    restoreScan(scanId) {
      return rw(async () => {
        if ((await scanRow(scanId)).deletedAt === null) return;
        const all = await ofScan(scanId);
        const withScan = all.filter((c) => c.deletedAt !== null && c.trashedWith === 'scan');
        // Never an active scan without compositions: if none went with it, all of its trashed ones come back.
        for (const c of withScan.length ? withScan : all.filter((c) => c.deletedAt !== null)) await touch(c.id, { deletedAt: null, trashedWith: null });
        await touchScan(scanId, { deletedAt: null });
      });
    },

    purgeScan(scanId) {
      return rw(async () => {
        for (const c of await ofScan(scanId)) {
          await db.versions.where('compositionId').equals(c.id).delete();
          await db.compositions.delete(c.id);
        }
        await db.pages.where('scanId').equals(scanId).delete();
        await db.scans.delete(scanId);
      });
    },

    saveCalibration(calibration, sourceName) {
      return db.dexie.transaction('rw', [db.instruments, db.calibrations], async () => {
        const instrument = await liveInstrument(calibration.instrumentId);
        const t = now();
        const row = await addCalibration(instrument.id, calibration, sourceName, t);
        // The new one plays: a pinned older one is let go.
        if (instrument.activeCalibrationId !== null) {
          await db.instruments.update(instrument.id, { activeCalibrationId: null, rev: instrument.rev + 1, updatedAt: t });
        }
        return calibrationInfo(row);
      });
    },

    async latestCalibration(instrumentId) {
      const [newest] = await calibrationRows(instrumentId);
      return newest ? { ...calibrationInfo(newest), calibration: newest.calibration } : null;
    },

    async calibrations(instrumentId) {
      return (await calibrationRows(instrumentId)).map(calibrationInfo);
    },

    instruments() {
      return db.dexie.transaction('r', [db.instruments], async () => activeInstruments(await db.instruments.toArray()).map(instrumentInfo));
    },

    async saveInstrument(def) {
      const clean = storedDef(checkInstrument(def));
      return db.dexie.transaction('rw', [db.instruments], async () => {
        const t = now();
        const old = await db.instruments.get(clean.id);
        if (old && old.deletedAt !== null) throw new Error(`бандуру видалено: ${clean.id}`);
        const next: InstrumentRow = old ? { ...old, ...clean, rev: old.rev + 1, updatedAt: t } : newInstrumentRow(clean, t);
        await db.instruments.put(next);
        return instrumentInfo(next);
      });
    },

    async saveBandura(def, calibration, sourceName) {
      const clean = storedDef(checkInstrument(def));
      if (calibration.instrumentId !== clean.id) throw new Error(`калібрування іншої бандури: ${calibration.instrumentId} ≠ ${clean.id}`);
      return db.dexie.transaction('rw', [db.instruments, db.calibrations], async (): Promise<SavedBandura> => {
        const t = now();
        const old = await db.instruments.get(clean.id);
        if (old && old.deletedAt !== null) throw new Error(`бандуру видалено: ${clean.id}`);
        // One write of the row: the new calibration plays, so a pin is let go in the same step (rev+1 once).
        const next: InstrumentRow = old ? { ...old, ...clean, activeCalibrationId: null, rev: old.rev + 1, updatedAt: t } : newInstrumentRow(clean, t);
        await db.instruments.put(next);
        return { instrument: instrumentInfo(next), calibration: calibrationInfo(await addCalibration(next.id, calibration, sourceName, t)) };
      });
    },

    activeInstrument() {
      return db.dexie.transaction('r', [db.instruments, db.settings, db.calibrations], async () => {
        const row = await activeRow();
        if (!row) return null;
        const cal = pickCalibration(row, await db.calibrations.where('instrumentId').equals(row.id).toArray());
        return { def: storedDef(row), calibration: cal ? storedCalibration(cal) : null };
      });
    },

    banduras() {
      return db.dexie.transaction('r', [db.instruments, db.settings, db.calibrations], async (): Promise<Banduras> => {
        const active = await activeRow();
        const all = await db.calibrations.toArray();
        const items = activeInstruments(await db.instruments.toArray()).map((r): BanduraState => {
          const own = all.filter((c) => c.instrumentId === r.id);
          const current = pickCalibration(r, own);
          return { def: storedDef(r), current: current ? storedCalibration(current) : null, history: activeCalibrations(own).map((c) => ({ ...storedCalibration(c), fits: calibrationFits(r, c.calibration) })) };
        });
        return { activeId: active?.id ?? null, items };
      });
    },

    renameInstrument(id, name) {
      const clean = name.trim();
      if (!clean) return Promise.reject(new Error('назва порожня'));
      return db.dexie.transaction('rw', [db.instruments], async () => {
        const r = await liveInstrument(id);
        if (r.name === clean) return;
        await db.instruments.update(id, { name: clean, rev: r.rev + 1, updatedAt: now() });
      });
    },

    deleteInstrument(id) {
      return db.dexie.transaction('rw', [db.instruments, db.calibrations], async () => {
        const r = await liveInstrument(id);
        if (activeInstruments(await db.instruments.toArray()).length < 2) throw new Error('Остання бандура не видаляється');
        const t = now();
        await db.instruments.update(id, { deletedAt: t, rev: r.rev + 1, updatedAt: t });
        for (const c of await calibrationRows(id)) await db.calibrations.update(c.id, { deletedAt: t, rev: c.rev + 1 });
      });
    },

    setActiveCalibration(instrumentId, calibrationId) {
      return db.dexie.transaction('rw', [db.instruments, db.calibrations], async () => {
        const r = await liveInstrument(instrumentId);
        const c = await db.calibrations.get(calibrationId);
        if (!c || c.deletedAt !== null || c.instrumentId !== instrumentId) throw new Error(`калібрування не знайдено: ${calibrationId}`);
        if (!calibrationFits(r, c.calibration)) throw new Error('калібрування іншого строю: ноти бандури змінилися');
        if (r.activeCalibrationId === calibrationId) return;
        await db.instruments.update(instrumentId, { activeCalibrationId: calibrationId, rev: r.rev + 1, updatedAt: now() });
      });
    },

    setActiveInstrument(id) {
      return db.dexie.transaction('rw', [db.instruments, db.settings], async () => {
        await liveInstrument(id);
        const old = await db.settings.get('activeInstrumentId');
        if (old?.value === id) return;
        await db.settings.put({ key: 'activeInstrumentId', value: id, rev: (old?.rev ?? 0) + 1, updatedAt: now() });
      });
    },

    close() {
      db.dexie.close();
    },
  };
}

function storedCalibration(r: CalibrationRow): StoredCalibration {
  return { ...calibrationInfo(r), calibration: r.calibration };
}

function calibrationInfo(r: CalibrationRow): CalibrationInfo {
  return { id: r.id, instrumentId: r.instrumentId, createdAt: r.createdAt, sourceName: r.sourceName };
}

function composition(r: CompositionRow, scan: ScanRow | undefined, versionCount: number): Composition {
  return { ...compositionInfo(r, scan, versionCount), score: { ...scoreFromJson(r.doc), id: r.id, title: r.title } };
}

function versionInfo(v: VersionRow): VersionInfo {
  return { id: v.id, compositionId: v.compositionId, rev: v.rev, createdAt: v.createdAt, reason: v.reason };
}

/** A copy the caller cannot mutate later (IPC buffers may be views into bigger ones). */
function ownBytes(b: ArrayBuffer | Uint8Array): ArrayBuffer {
  return ArrayBuffer.isView(b) ? (new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice().buffer as ArrayBuffer) : b.slice(0);
}
