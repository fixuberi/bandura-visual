import type Dexie from 'dexie';
import { pagesHash } from '../../content/pages-hash';
import type { CompositionRow, PageRow, ScanRow } from '../../model/records';

/**
 * Runs on every open, before any query (`dexie.on('ready')`); idempotent, a no-op once every scan with pages has a hash.
 * 1. Scans with pages and `pagesHash: null` (made by the v3 upgrade) get it — hashed outside a transaction (WebCrypto).
 * 2. If any got one, scans with an equal `pagesHash` are merged (critic #2: the migration made one scan per composition,
 *    re-recognitions of the same pages were separate): the oldest is kept, the others' compositions move under it, their
 *    pages and rows are deleted. The kept scan is active if any merged one was; then compositions that went to the trash
 *    with a merged scan stay trashed alone (`trashedWith: null`).
 * `db` is the vip instance Dexie passes to ready subscribers: only it may query while the open is not complete.
 */
export async function backfillScans(db: Dexie): Promise<void> {
  const missing = (await db.table<ScanRow, string>('scans').toArray()).filter((s) => s.pageCount > 0 && s.pagesHash === null);
  if (!missing.length) return;
  const hashes = new Map<string, string | null>();
  for (const scan of missing) {
    const pages = await db.table<PageRow, [string, number]>('pages').where('scanId').equals(scan.id).sortBy('index');
    hashes.set(scan.id, await pagesHash(pages.map((p) => p.png)));
  }

  await db.transaction('rw', ['scans', 'compositions', 'pages'], async () => {
    const scans = db.table<ScanRow, string>('scans');
    const compositions = db.table<CompositionRow, string>('compositions');
    for (const [id, hash] of hashes) if (hash) await scans.update(id, { pagesHash: hash });

    const groups = new Map<string, ScanRow[]>();
    for (const s of await scans.toArray()) if (s.pagesHash) groups.set(s.pagesHash, [...(groups.get(s.pagesHash) ?? []), s]);
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      const [kept] = group.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
      const active = group.some((s) => s.deletedAt === null);
      for (const s of group) {
        for (const c of await compositions.where('scanId').equals(s.id).toArray()) {
          const trashedWith = active ? null : c.trashedWith;
          if (c.scanId !== kept.id || c.trashedWith !== trashedWith) await compositions.put({ ...c, scanId: kept.id, trashedWith, rev: c.rev + 1 });
        }
        if (s === kept) continue;
        await db.table('pages').where('scanId').equals(s.id).delete();
        await scans.delete(s.id);
      }
      await scans.put({
        ...kept,
        updatedAt: Math.max(...group.map((s) => s.updatedAt)),
        deletedAt: active ? null : Math.max(...group.map((s) => s.deletedAt!)),
        rev: kept.rev + 1,
      });
    }
  });
}
