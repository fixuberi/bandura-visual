import type { CompositionInfo, ScanEntry, Shelf } from '../../../core/library';

/** The page filter «усі / композиції / вправи». */
export type ShelfFilter = 'all' | 'composition' | 'exercise';

/** What the columns show; null = the column is hidden. */
export interface ShelfView {
  readonly scans: readonly ScanEntry[];
  readonly files: readonly CompositionInfo[] | null;
  readonly recordings: readonly CompositionInfo[] | null;
}

/**
 * W6: the filter sorts scans by type; files and recordings are always compositions, so «композиції» keeps them and
 * «вправи» hides their columns.
 */
export function filterShelf(shelf: Shelf, filter: ShelfFilter): ShelfView {
  if (filter === 'all') return shelf;
  const scans = shelf.scans.filter((s) => s.type === filter);
  return filter === 'exercise' ? { scans, files: null, recordings: null } : { ...shelf, scans };
}
