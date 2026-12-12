/**
 * core/library — where compositions live and how they don't get lost. Local-first (D15): IndexedDB via Dexie in the
 * renderer; the cloud (Supabase, M2a/M2b) will sync the same rows later (`rev`, `deletedAt`, append-only versions).
 *
 * How it works (every operation below is one Dexie transaction; hashes are computed before it starts):
 *
 *   create(score, {pages})  contentHash (content/content-hash.ts: canonical JSON without id/title)
 *                           ├─ an active composition with that hash exists → return it (`existing`), no duplicate
 *                           └─ else: compositions row (rev 1) + version 'create' + scanPages
 *   save(id, score)         autosave of the current doc: same hash → no-op; else rev+1, and a version 'auto' only if
 *                           the newest version is ≥ 5 min old (versions/policy.ts)
 *   snapshot(id, reason)    version of the stored doc ('manual' = «Зберегти версію», 'before-edit' = M3a before the
 *                           first edit after opening); if the newest version already has this content, returns it
 *   restoreVersion(id, v)   snapshot 'before-restore' first, then the version's doc becomes current (rev+1)
 *   rename / moveToTrash / restoreFromTrash   rev+1 (title lives in the row and in the doc)
 *   purge(id)               the row, its versions and pages — gone
 *   list('active'|'trash'), get(id), history(id), pages(id)   reads
 *   saveCalibration / latestCalibration / calibrations   string calibrations per instrument (F15), append-only;
 *                           the newest is the active one. Recordings keep only a reference to their audio file
 *                           (`create(score, {recording})` → CompositionInfo.recording), not the audio.
 *
 * Score ⇄ stored doc: core/score `scoreToJson` / `scoreFromJson` (schemaVersion 1).
 * Folders: model/ — rows and returned types; store/ — Dexie schema; content/ — what "same content" means;
 * versions/ — when a version is written.
 */
import { scoreFromJson, scoreToJson, type Score } from '../score';
import { contentHash } from './content/content-hash';
import type { RecordingCalibration } from '../recognition/recording';
import type {
  CalibrationInfo,
  CalibrationRow,
  Composition,
  CompositionInfo,
  CompositionRow,
  CreateResult,
  RecordingRef,
  SaveResult,
  ScanPage,
  ScanPageInput,
  SnapshotResult,
  StoredCalibration,
  VersionInfo,
  VersionReason,
  VersionRow,
} from './model/records';
import { openDb, type DbOptions } from './store/database';
import { needsAutoVersion } from './versions/policy';

export type {
  CalibrationInfo,
  Composition,
  CompositionInfo,
  CreateResult,
  RecordingRef,
  SaveResult,
  ScanPage,
  ScanPageInput,
  SnapshotResult,
  StoredCalibration,
  VersionInfo,
  VersionReason,
} from './model/records';
export { AUTO_VERSION_INTERVAL_MS } from './versions/policy';
export { contentHash } from './content/content-hash';

export interface Library {
  /** Active (newest change first) or the trash (newest deletion first). */
  list(view?: 'active' | 'trash'): Promise<CompositionInfo[]>;
  get(id: string): Promise<Composition | null>;
  /** Saves a new composition (with its first version and scan pages), or finds the same content already saved. */
  create(score: Score, opts?: { title?: string; pages?: readonly ScanPageInput[]; recording?: RecordingRef }): Promise<CreateResult>;
  /** Autosave of the current document. */
  save(id: string, score: Score): Promise<SaveResult>;
  /** Writes the stored document as a version. */
  snapshot(id: string, reason?: VersionReason): Promise<SnapshotResult>;
  /** Newest first. */
  history(id: string): Promise<VersionInfo[]>;
  /** Makes a version current again; the state it replaces is kept as a version. */
  restoreVersion(id: string, versionId: string): Promise<Composition>;
  rename(id: string, title: string): Promise<void>;
  moveToTrash(id: string): Promise<void>;
  restoreFromTrash(id: string): Promise<void>;
  /** Deletes forever, with versions and pages. */
  purge(id: string): Promise<void>;
  /** Scan pages in order (empty for files). */
  pages(id: string): Promise<ScanPage[]>;
  /** Keeps a new calibration; it becomes the instrument's active one. */
  saveCalibration(calibration: RecordingCalibration, sourceName: string): Promise<CalibrationInfo>;
  /** The newest calibration of the instrument, or null. */
  latestCalibration(instrumentId: string): Promise<StoredCalibration | null>;
  /** Newest first. */
  calibrations(instrumentId: string): Promise<CalibrationInfo[]>;
  close(): void;
}

export interface LibraryOptions extends DbOptions {
  /** Clock (tests). */
  readonly now?: () => number;
}

export const UNTITLED = 'Без назви';

export function openLibrary(opts: LibraryOptions = {}): Library {
  const db = openDb(opts);
  const now = opts.now ?? Date.now;
  const uuid = () => globalThis.crypto.randomUUID();
  const rw = <T>(work: () => Promise<T>) => db.dexie.transaction('rw', db.compositions, db.versions, db.scanPages, work);

  async function row(id: string): Promise<CompositionRow> {
    const r = await db.compositions.get(id);
    if (!r) throw new Error(`композицію не знайдено: ${id}`);
    return r;
  }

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

  async function putPages(id: string, pages: readonly ScanPageInput[]): Promise<void> {
    await db.scanPages.bulkPut(
      pages.map((p, index) => ({
        compositionId: id,
        index,
        fileName: p.fileName,
        png: ownBytes(p.png),
        width: p.width,
        height: p.height,
        scale: p.scale,
      })),
    );
  }

  async function touch(id: string, change: Partial<CompositionRow>): Promise<void> {
    const r = await row(id);
    await db.compositions.update(id, { ...change, rev: r.rev + 1, updatedAt: now() });
  }

  async function calibrationRows(instrumentId: string): Promise<CalibrationRow[]> {
    const rows = await db.calibrations.where('instrumentId').equals(instrumentId).toArray();
    return rows.sort((a, b) => b.createdAt - a.createdAt);
  }

  return {
    async list(view = 'active') {
      const rows = await db.compositions.toArray();
      const trash = view === 'trash';
      return rows
        .filter((r) => (r.deletedAt !== null) === trash)
        .sort((a, b) => (trash ? b.deletedAt! - a.deletedAt! : b.updatedAt - a.updatedAt))
        .map(info);
    },

    async get(id) {
      const r = await db.compositions.get(id);
      return r ? composition(r) : null;
    },

    async create(score, opts = {}) {
      const hash = await contentHash(score);
      const pages = opts.pages ?? [];
      return rw(async () => {
        const same = (await db.compositions.where('contentHash').equals(hash).toArray()).find((r) => r.deletedAt === null);
        if (same) {
          if (pages.length && same.pageCount === 0) {
            await putPages(same.id, pages);
            await db.compositions.update(same.id, { pageCount: pages.length });
          }
          return { id: same.id, title: same.title, existing: true };
        }
        const id = uuid();
        const title = (opts.title ?? score.title).trim() || UNTITLED;
        const t = now();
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
          pageCount: pages.length,
          lastVersionAt: t,
          ...(opts.recording ? { recording: { ...opts.recording } } : {}),
        };
        await db.compositions.add(r);
        await addVersion(r, 'create', t);
        await putPages(id, pages);
        return { id, title, existing: false };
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
        if (v.contentHash === r.contentHash) return composition(await row(id));
        const next: CompositionRow = {
          ...(await row(id)),
          doc: { ...v.doc, id, title: r.title },
          contentHash: v.contentHash,
          rev: r.rev + 1,
          updatedAt: now(),
        };
        await db.compositions.put(next);
        return composition(next);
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
      return rw(() => touch(id, { deletedAt: now() }));
    },

    restoreFromTrash(id) {
      return rw(() => touch(id, { deletedAt: null }));
    },

    purge(id) {
      return rw(async () => {
        await db.versions.where('compositionId').equals(id).delete();
        await db.scanPages.where('compositionId').equals(id).delete();
        await db.compositions.delete(id);
      });
    },

    async pages(id) {
      const rows = await db.scanPages.where('compositionId').equals(id).sortBy('index');
      return rows.map(({ png, ...p }) => ({ ...p, png: new Blob([png], { type: 'image/png' }) }));
    },

    async saveCalibration(calibration, sourceName) {
      const row: CalibrationRow = { id: uuid(), instrumentId: calibration.instrumentId, createdAt: now(), sourceName, calibration };
      await db.calibrations.add(row);
      return calibrationInfo(row);
    },

    async latestCalibration(instrumentId) {
      const [newest] = await calibrationRows(instrumentId);
      return newest ? { ...calibrationInfo(newest), calibration: newest.calibration } : null;
    },

    async calibrations(instrumentId) {
      return (await calibrationRows(instrumentId)).map(calibrationInfo);
    },

    close() {
      db.dexie.close();
    },
  };
}

function info(r: CompositionRow): CompositionInfo {
  return {
    id: r.id,
    title: r.title,
    source: r.source,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    deletedAt: r.deletedAt,
    rev: r.rev,
    pageCount: r.pageCount,
    ...(r.recording ? { recording: r.recording } : {}),
  };
}

function calibrationInfo(r: CalibrationRow): CalibrationInfo {
  return { id: r.id, instrumentId: r.instrumentId, createdAt: r.createdAt, sourceName: r.sourceName };
}

function composition(r: CompositionRow): Composition {
  return { ...info(r), score: { ...scoreFromJson(r.doc), id: r.id, title: r.title } };
}

function versionInfo(v: VersionRow): VersionInfo {
  return { id: v.id, compositionId: v.compositionId, rev: v.rev, createdAt: v.createdAt, reason: v.reason };
}

/** A copy the caller cannot mutate later (IPC buffers may be views into bigger ones). */
function ownBytes(b: ArrayBuffer | Uint8Array): ArrayBuffer {
  return ArrayBuffer.isView(b) ? (new Uint8Array(b.buffer, b.byteOffset, b.byteLength).slice().buffer as ArrayBuffer) : b.slice(0);
}
