import type { CompositionInfo, Shelf } from '../../core/library';

/** The tag of a row («З бібліотеки…», O10): a scan composition by its scan's type, else by source. */
export type LibraryRowKind = 'композиція' | 'вправа' | 'файл' | 'запис';

export interface LibraryRow {
  readonly id: string;
  readonly title: string;
  /** The scan's title, when the scan has several compositions. */
  readonly subtitle?: string;
  readonly kind: LibraryRowKind;
  /** Of the composition, ms since epoch. */
  readonly updatedAt: number;
  /** The playing one: marked «зараз відкрито» and not openable. */
  readonly current: boolean;
}

/**
 * The dialog's library list (O10): every active composition of the shelf in one list, recently changed first, filtered
 * by `query` (case-insensitive, trimmed, part of the title).
 */
export function libraryRows(shelf: Shelf, currentId: string | null, query = ''): LibraryRow[] {
  const row = (c: CompositionInfo, kind: LibraryRowKind, subtitle?: string): LibraryRow => ({
    id: c.id,
    title: c.title,
    ...(subtitle ? { subtitle } : {}),
    kind,
    updatedAt: c.updatedAt,
    current: c.id === currentId,
  });
  const rows = [
    ...shelf.scans.flatMap((s) =>
      s.compositions.map((c) => row(c, s.type === 'exercise' ? 'вправа' : 'композиція', s.compositions.length > 1 ? s.title : undefined)),
    ),
    ...shelf.files.map((c) => row(c, 'файл')),
    ...shelf.recordings.map((c) => row(c, 'запис')),
  ];
  const q = query.trim().toLocaleLowerCase();
  return rows.filter((r) => !q || r.title.toLocaleLowerCase().includes(q)).sort((a, b) => b.updatedAt - a.updatedAt);
}
