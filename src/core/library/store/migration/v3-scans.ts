import type { Transaction } from 'dexie';
import type { CompositionRow, PageRow, ScanRow } from '../../model/records';

/** A v1/v2 composition row: pages were counted on it and stored per composition. */
type OldComposition = Omit<CompositionRow, 'scanId' | 'trashedWith'> & { pageCount?: number };
type OldPage = Omit<PageRow, 'scanId'> & { compositionId: string };

/**
 * Dexie version 3 upgrade (BV-20): scans become rows of their own.
 * Every composition with pages or from OMR → a scan with the composition's id, title, times and trash state (rev 1,
 * pagesHash null: WebCrypto is async and would let the upgrade transaction commit — `backfillScans` computes it on
 * the first open). The composition points at it (`scanId`), is `trashedWith: 'scan'` when it was in the trash, and loses
 * `pageCount`; its `scanPages` rows are copied to `pages`. All other compositions get `scanId: null`.
 * Only `tx.table(...)` — the app's table objects belong to the newest schema. Pages are read per composition.
 */
export async function upgradeToScans(tx: Transaction): Promise<void> {
  const compositions = tx.table<OldComposition, string>('compositions');
  const oldPages = tx.table<OldPage, [string, number]>('scanPages');
  const scans = tx.table<ScanRow, string>('scans');
  const pages = tx.table<PageRow, [string, number]>('pages');

  for (const old of await compositions.toArray()) {
    const { pageCount = 0, ...rest } = old;
    const own = await oldPages.where('compositionId').equals(old.id).sortBy('index');
    const isScan = pageCount > 0 || own.length > 0 || old.source === 'omr';
    const next: CompositionRow = { ...rest, scanId: isScan ? old.id : null, trashedWith: isScan && old.deletedAt !== null ? 'scan' : null };
    if (isScan) {
      await scans.add({
        id: old.id,
        title: old.title,
        type: 'composition',
        pageCount: own.length,
        pagesHash: null,
        createdAt: old.createdAt,
        updatedAt: old.updatedAt,
        deletedAt: old.deletedAt,
        rev: 1,
      });
      await pages.bulkAdd(own.map(({ compositionId, ...p }) => ({ ...p, scanId: compositionId })));
    }
    await compositions.put(next);
  }
}
