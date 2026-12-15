import type { CompositionInfo, ScanInfo } from '../../core/library';
import { formatDate, formatDuration, pagesLabel, rowMeta, rowTag, scanMeta, trashMeta, versionsLabel } from './wording';

const at = (d: number, h = 14, m = 5) => new Date(2026, 10, d, h, m).getTime();
const comp = (over: Partial<CompositionInfo> = {}): CompositionInfo => ({
  id: 'c',
  title: 'Щедрик',
  source: 'musicxml',
  createdAt: at(12),
  updatedAt: at(12),
  deletedAt: null,
  rev: 1,
  scanId: null,
  pageCount: 0,
  versionCount: 1,
  ...over,
});

describe('library wording', () => {
  it('agrees «сторінка» and «версія» with the number', () => {
    expect([1, 2, 5, 11, 21, 22, 14].map(pagesLabel)).toEqual([
      '1 сторінка',
      '2 сторінки',
      '5 сторінок',
      '11 сторінок',
      '21 сторінка',
      '22 сторінки',
      '14 сторінок',
    ]);
    expect([1, 2, 5, 12].map(versionsLabel)).toEqual(['1 версія', '2 версії', '5 версій', '12 версій']);
  });

  it('formats dates as dd.mm.yyyy hh:mm in local time, durations as m:ss', () => {
    expect(formatDate(new Date(2026, 10, 2, 9, 5).getTime())).toBe('02.11.2026 09:05');
    expect([0, 48.4, 61, 725].map(formatDuration)).toEqual(['0:00', '0:48', '1:01', '12:05']);
  });

  it('row tag: file format, recording file extension, nothing under a scan', () => {
    expect(rowTag(comp(), 'file')).toBe('MusicXML');
    expect(rowTag(comp({ source: 'midi' }), 'file')).toBe('MIDI');
    const recording = { fileName: 'запис 2026-12-10.wav', sampleRate: 48000, duration: 48 };
    expect(rowTag(comp({ source: 'recording', recording }), 'recording')).toBe('WAV');
    expect(rowTag(comp({ source: 'recording' }), 'recording')).toBe('');
    expect(rowTag(comp({ source: 'omr' }), 'scan')).toBe('');
  });

  it('meta lines per column', () => {
    expect(rowMeta(comp(), 'scan')).toBe('розпізнано 12.11.2026 14:05');
    expect(rowMeta(comp({ updatedAt: at(14, 21, 40) }), 'scan')).toBe('розпізнано 12.11.2026 14:05 · змінено 14.11.2026 21:40');
    expect(rowMeta(comp({ versionCount: 2 }), 'file')).toBe('відкрито 12.11.2026 14:05 · 2 версії');
    const recording = { fileName: 'a.wav', sampleRate: 48000, duration: 48.2 };
    expect(rowMeta(comp({ source: 'recording', recording }), 'recording')).toBe('0:48 · розпізнано 12.11.2026 14:05');
    const scan: ScanInfo = { id: 's', title: 'Скан', type: 'composition', pageCount: 7, createdAt: at(12), updatedAt: at(12), deletedAt: null, rev: 1 };
    expect(scanMeta(scan)).toBe('7 сторінок · завантажено 12.11.2026 14:05');
    expect(scanMeta({ ...scan, pageCount: 0 })).toBe('завантажено 12.11.2026 14:05');
    expect(trashMeta({ ...scan, deletedAt: at(13, 22, 10) })).toBe('скан · видалено 13.11.2026 22:10');
    expect(trashMeta(comp({ source: 'recording', deletedAt: at(8) }))).toBe('запис · видалено 08.11.2026 14:05');
  });
});
