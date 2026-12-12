import Dexie, { type Table } from 'dexie';
import type { CalibrationRow, CompositionRow, ScanPageRow, VersionRow } from '../model/records';

export const DEFAULT_DB_NAME = 'bandura-visual-library';

export interface LibraryDb {
  readonly dexie: Dexie;
  readonly compositions: Table<CompositionRow, string>;
  readonly versions: Table<VersionRow, string>;
  readonly scanPages: Table<ScanPageRow, [string, number]>;
  readonly calibrations: Table<CalibrationRow, string>;
}

export interface DbOptions {
  readonly name?: string;
  /** Tests pass fake-indexeddb here; the app uses the browser's. */
  readonly indexedDB?: IDBFactory;
  readonly IDBKeyRange?: typeof IDBKeyRange;
}

/**
 * Schema. Indexed fields only; rows carry more (records.ts). `deletedAt` is not indexed: IndexedDB skips null keys,
 * and the library is small enough to filter in memory. A new schema = a new `version(n)` with an upgrade, never an edit.
 */
export function openDb(opts: DbOptions = {}): LibraryDb {
  const dexie = new Dexie(opts.name ?? DEFAULT_DB_NAME, {
    ...(opts.indexedDB ? { indexedDB: opts.indexedDB } : {}),
    ...(opts.IDBKeyRange ? { IDBKeyRange: opts.IDBKeyRange } : {}),
  });
  dexie.version(1).stores({
    compositions: 'id, contentHash, updatedAt',
    versions: 'id, compositionId',
    scanPages: '[compositionId+index], compositionId',
  });
  // 2 (MR.3): string calibrations of the instruments; nothing to migrate.
  dexie.version(2).stores({ calibrations: 'id, instrumentId, createdAt' });
  return {
    dexie,
    compositions: dexie.table('compositions'),
    versions: dexie.table('versions'),
    scanPages: dexie.table('scanPages'),
    calibrations: dexie.table('calibrations'),
  };
}
