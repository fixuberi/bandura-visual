import type { CompositionInfo, CompositionRow, ScanEntry, ScanInfo, ScanRow, Shelf, Trash } from '../model/records';

/**
 * How rows are shown: list rows without documents, and the two grouped reads. Groups are derived, not stored:
 * a composition with a scan → under its scan; otherwise by source — MusicXML / MIDI → files, recording / audio → recordings.
 */

/** Versions per composition id (absent = 0). */
export type VersionCounts = ReadonlyMap<string, number>;

export function compositionInfo(r: CompositionRow, scan: ScanRow | undefined, versionCount = 0): CompositionInfo {
  return {
    id: r.id,
    title: r.title,
    source: r.source,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    deletedAt: r.deletedAt,
    rev: r.rev,
    scanId: r.scanId,
    pageCount: scan?.pageCount ?? 0,
    versionCount,
    ...(r.recording ? { recording: r.recording } : {}),
  };
}

export function scanInfo(s: ScanRow): ScanInfo {
  return { id: s.id, title: s.title, type: s.type, pageCount: s.pageCount, createdAt: s.createdAt, updatedAt: s.updatedAt, deletedAt: s.deletedAt, rev: s.rev };
}

/** Active scans (with their active compositions), files and recordings; newest change first. */
export function shelfOf(scans: readonly ScanRow[], rows: readonly CompositionRow[], counts: VersionCounts): Shelf {
  const info = (r: CompositionRow) => compositionInfo(r, undefined, counts.get(r.id) ?? 0);
  const byId = new Map(scans.map((s) => [s.id, s]));
  const active = rows.filter((r) => r.deletedAt === null).sort(newestChange);
  const loose = active.filter((r) => !r.scanId || !byId.has(r.scanId));
  const entries = scans
    .filter((s) => s.deletedAt === null)
    .map((s) => entry(s, active.filter((r) => r.scanId === s.id), counts))
    .sort((a, b) => lastChange(b) - lastChange(a) || b.createdAt - a.createdAt);
  return {
    scans: entries,
    files: loose.filter((r) => !isRecording(r)).map(info),
    recordings: loose.filter(isRecording).map(info),
  };
}

/** Trashed scans with the compositions that went with them; every other trashed composition alone. Newest deletion first. */
export function trashOf(scans: readonly ScanRow[], rows: readonly CompositionRow[], counts: VersionCounts): Trash {
  const byId = new Map(scans.map((s) => [s.id, s]));
  const trashed = rows.filter((r) => r.deletedAt !== null).sort(newestDeletion);
  const carried = (r: CompositionRow) => r.trashedWith === 'scan' && !!r.scanId && byId.get(r.scanId)?.deletedAt != null;
  return {
    scans: scans
      .filter((s) => s.deletedAt !== null)
      .sort(newestDeletion)
      .map((s) => entry(s, trashed.filter((r) => r.scanId === s.id && carried(r)), counts)),
    compositions: trashed.filter((r) => !carried(r)).map((r) => compositionInfo(r, r.scanId ? byId.get(r.scanId) : undefined, counts.get(r.id) ?? 0)),
  };
}

function entry(s: ScanRow, rows: readonly CompositionRow[], counts: VersionCounts): ScanEntry {
  return { ...scanInfo(s), compositions: rows.map((r) => compositionInfo(r, s, counts.get(r.id) ?? 0)) };
}

/** A scan moves up when it or one of its compositions changed. */
function lastChange(e: ScanEntry): number {
  return Math.max(e.updatedAt, ...e.compositions.map((c) => c.updatedAt));
}

function isRecording(r: CompositionRow): boolean {
  return r.source === 'recording' || r.source === 'audio';
}

type Times = { createdAt: number; updatedAt: number; deletedAt: number | null };
const newestChange = (a: Times, b: Times) => b.updatedAt - a.updatedAt || b.createdAt - a.createdAt;
const newestDeletion = (a: Times, b: Times) => b.deletedAt! - a.deletedAt! || newestChange(a, b);
