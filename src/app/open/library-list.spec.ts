import type { CompositionInfo, ScanEntry, Shelf } from '../../core/library';
import { libraryRows } from './library-list';

const comp = (id: string, title: string, updatedAt: number, over: Partial<CompositionInfo> = {}): CompositionInfo => ({
  id,
  title,
  source: 'musicxml',
  createdAt: 0,
  updatedAt,
  deletedAt: null,
  rev: 1,
  scanId: null,
  pageCount: 0,
  versionCount: 1,
  ...over,
});
const scan = (id: string, title: string, type: ScanEntry['type'], compositions: CompositionInfo[]): ScanEntry => ({
  id,
  title,
  type,
  pageCount: 2,
  createdAt: 0,
  updatedAt: 0,
  deletedAt: null,
  rev: 1,
  compositions,
});

const shelf: Shelf = {
  scans: [
    scan('s1', 'Збірка', 'composition', [comp('a', 'Про Супруна', 50, { source: 'omr', scanId: 's1' }), comp('b', 'Про Супруна (2)', 10, { source: 'omr', scanId: 's1' })]),
    scan('s2', 'Етюди', 'exercise', [comp('c', 'Етюд', 40, { source: 'omr', scanId: 's2' })]),
  ],
  files: [comp('d', 'Щедрик', 30)],
  recordings: [comp('e', 'запис', 60, { source: 'recording' })],
};

describe('libraryRows (O10)', () => {
  it('flattens the shelf, newest change first, with kind tags; the scan title only when it has several compositions', () => {
    expect(libraryRows(shelf, null)).toEqual([
      { id: 'e', title: 'запис', kind: 'запис', updatedAt: 60, current: false },
      { id: 'a', title: 'Про Супруна', subtitle: 'Збірка', kind: 'композиція', updatedAt: 50, current: false },
      { id: 'c', title: 'Етюд', kind: 'вправа', updatedAt: 40, current: false },
      { id: 'd', title: 'Щедрик', kind: 'файл', updatedAt: 30, current: false },
      { id: 'b', title: 'Про Супруна (2)', subtitle: 'Збірка', kind: 'композиція', updatedAt: 10, current: false },
    ]);
  });

  it('marks the playing one', () => {
    expect(libraryRows(shelf, 'd').filter((r) => r.current).map((r) => r.id)).toEqual(['d']);
  });

  it('filters by title, case-insensitive and trimmed; an empty query keeps all', () => {
    expect(libraryRows(shelf, null, '  супруна ').map((r) => r.id)).toEqual(['a', 'b']);
    expect(libraryRows(shelf, null, 'ЩЕД').map((r) => r.id)).toEqual(['d']);
    expect(libraryRows(shelf, null, '   ')).toHaveLength(5);
    expect(libraryRows(shelf, null, 'нема')).toEqual([]);
  });

  it('an empty shelf → no rows', () => {
    expect(libraryRows({ scans: [], files: [], recordings: [] }, null)).toEqual([]);
  });
});
