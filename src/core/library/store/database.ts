import Dexie, { type Table } from 'dexie';
import type { CalibrationRow, CompositionRow, InstrumentRow, PageRow, ScanRow, SettingRow, VersionRow } from '../model/records';
import { backfillScans } from './migration/backfill-scans';
import { upgradeToScans } from './migration/v3-scans';
import { seedInstruments, upgradeToInstruments } from './migration/v5-instruments';
import { upgradeToNormalizedReferences } from './migration/v6-references';

export const DEFAULT_DB_NAME = 'bandura-visual-library';

export interface LibraryDb {
  readonly dexie: Dexie;
  readonly scans: Table<ScanRow, string>;
  readonly compositions: Table<CompositionRow, string>;
  readonly versions: Table<VersionRow, string>;
  readonly pages: Table<PageRow, [string, number]>;
  readonly calibrations: Table<CalibrationRow, string>;
  readonly instruments: Table<InstrumentRow, string>;
  readonly settings: Table<SettingRow, string>;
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
export function openDb(opts: DbOptions = {}, now: () => number = Date.now): LibraryDb {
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
  // 3 (BV-20): scans own the pages and the type; compositions point at them. `pages` is a new table because a primary
  // key cannot change in place.
  dexie
    .version(3)
    .stores({ scans: 'id, pagesHash', compositions: 'id, contentHash, updatedAt, scanId', pages: '[scanId+index], scanId' })
    .upgrade(upgradeToScans);
  // 4: the old pages are copied by 3.
  dexie.version(4).stores({ scanPages: null });
  // 5 (BV-30): banduras and settings (`activeInstrumentId`); calibrations get rev / deletedAt. «Моя бандура» is seeded
  // once: here for an existing database, in 'populate' for a new one (store/migration/v5-instruments.ts).
  dexie
    .version(5)
    .stores({ instruments: 'id', settings: 'key' })
    .upgrade((tx) => upgradeToInstruments(tx, now()));
  // 6 (BV-16 T2b): every bandura's `referenceHz` := ET + transposition + its offset (store/migration/v6-references.ts).
  // No index change. A new database seeds the already normalized «Моя бандура» (populate runs at the newest version).
  dexie
    .version(6)
    .stores({})
    .upgrade((tx) => upgradeToNormalizedReferences(tx, now()));
  dexie.on('populate', (tx) => seedInstruments(tx, now()));
  // Sticky: runs on every open of this instance. Dexie holds every other query until the returned promise settles.
  dexie.on('ready', (vip) => backfillScans(vip).catch((e) => console.error('[library] scan backfill failed; scans stay unmerged', e)), true);
  return {
    dexie,
    scans: dexie.table('scans'),
    compositions: dexie.table('compositions'),
    versions: dexie.table('versions'),
    pages: dexie.table('pages'),
    calibrations: dexie.table('calibrations'),
    instruments: dexie.table('instruments'),
    settings: dexie.table('settings'),
  };
}
