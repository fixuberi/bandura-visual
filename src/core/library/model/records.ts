/**
 * What the library stores (IndexedDB rows) and what it hands out. Field names match the future Supabase tables
 * (`scans`, `compositions`, `score_versions`), so M2b sync is a transport on top, not a migration.
 */
import type { InstrumentDef } from '../../instrument';
import type { RecordingCalibration } from '../../recognition/recording';
import type { Score, ScoreJson, ScoreSource } from '../../score';

/** Why a version was written (D15). */
export type VersionReason =
  /** First state, written by `create`. */
  | 'create'
  /** `save` after ≥ 5 min without a version. */
  | 'auto'
  /** «Зберегти версію». */
  | 'manual'
  /** Before the first edit after opening (M3a). */
  | 'before-edit'
  /** Current state, written by `restoreVersion` before it replaces the doc. */
  | 'before-restore';

/** What a scan is used as (L2: editable later). Only a filter: in the player an exercise is a composition (D31). */
export type ScanType = 'composition' | 'exercise';

/** A list row: everything but the document. */
export interface CompositionInfo {
  readonly id: string;
  readonly title: string;
  readonly source: ScoreSource;
  /** ms since epoch. */
  readonly createdAt: number;
  readonly updatedAt: number;
  /** null = active; a timestamp = in the trash («кошик»). */
  readonly deletedAt: number | null;
  /** Local change counter, +1 on every change of the row (doc, title, trash). Sync base for M2b. */
  readonly rev: number;
  /** The scan it was recognized from; null for files and recordings. */
  readonly scanId: string | null;
  /** Pages of its scan (0 without a scan or for a scan without stored pages). */
  readonly pageCount: number;
  /** Stored versions of the composition (history size). */
  readonly versionCount: number;
  /** The audio file a transcribed recording came from (F15); the audio itself is not stored (MR.4 reads it from disk). */
  readonly recording?: RecordingRef;
}

/** Where the audio of a `source: 'recording'` composition is. */
export interface RecordingRef {
  readonly fileName: string;
  /** Full path when known (Electron: saved take or opened file); absent in the browser. */
  readonly path?: string;
  readonly sampleRate: number;
  /** Seconds. */
  readonly duration: number;
}

/**
 * A string calibration of an instrument (F15). The instrument's active one is its `activeCalibrationId` when that
 * is set and not deleted, else its newest one.
 */
export interface CalibrationInfo {
  readonly id: string;
  readonly instrumentId: string;
  readonly createdAt: number;
  /** File name of the calibration take. */
  readonly sourceName: string;
}

/** A scanned set of pages (BV-20). Owns the pages and the type; compositions recognized from it point at it. */
export interface ScanInfo {
  readonly id: string;
  readonly title: string;
  readonly type: ScanType;
  readonly pageCount: number;
  readonly createdAt: number;
  /** Bumped on rename, type, trash, restore and when a composition is added to or removed from it. */
  readonly updatedAt: number;
  readonly deletedAt: number | null;
  readonly rev: number;
}

/** A scan with the compositions shown under it. */
export interface ScanEntry extends ScanInfo {
  readonly compositions: readonly CompositionInfo[];
}

/** The active library, grouped (W12–W14). Newest change first in every list. */
export interface Shelf {
  readonly scans: readonly ScanEntry[];
  /** MusicXML / MIDI. */
  readonly files: readonly CompositionInfo[];
  /** Transcribed recordings and audio. */
  readonly recordings: readonly CompositionInfo[];
}

/** The trash: trashed scans with the compositions that went with them, and compositions trashed alone. Newest deletion first. */
export interface Trash {
  readonly scans: readonly ScanEntry[];
  readonly compositions: readonly CompositionInfo[];
}

export interface StoredCalibration extends CalibrationInfo {
  readonly calibration: RecordingCalibration;
}

/** A calibration in a bandura's history; `fits` = it still describes the bandura's current `referenceHz` (W12, `calibrationFits`). */
export interface HistoryCalibration extends StoredCalibration {
  readonly fits: boolean;
}

/** What `saveBandura` wrote. */
export interface SavedBandura {
  readonly instrument: InstrumentInfo;
  readonly calibration: CalibrationInfo;
}

/** A bandura in the library: its stored def and when it was made / last changed. */
export interface InstrumentInfo extends InstrumentDef {
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** What plays: the active bandura and its active calibration (null = uncalibrated, plays `referenceHz`). */
export interface ActiveInstrument {
  readonly def: InstrumentDef;
  readonly calibration: StoredCalibration | null;
}

/** One bandura for the «Інструменти» page: its def, the calibration that plays, all calibrations (newest first). */
export interface BanduraState {
  readonly def: InstrumentDef;
  readonly current: StoredCalibration | null;
  readonly history: readonly HistoryCalibration[];
}

/** All live banduras (oldest first) and the one that plays (null = no banduras). */
export interface Banduras {
  readonly activeId: string | null;
  readonly items: readonly BanduraState[];
}

export interface Composition extends CompositionInfo {
  /** `score.id` = composition id, `score.title` = composition title. */
  readonly score: Score;
}

export interface VersionInfo {
  readonly id: string;
  readonly compositionId: string;
  /** Composition rev of the saved document. */
  readonly rev: number;
  readonly createdAt: number;
  readonly reason: VersionReason;
}

/** A scan page as Audiveris saw it (after downscaling); note coordinates (M3b) refer to this image. */
export interface ScanPageInput {
  readonly fileName: string;
  readonly png: ArrayBuffer | Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Prepared size / original size (1 = not scaled). */
  readonly scale: number;
}

export interface ScanPage extends Omit<ScanPageInput, 'png'> {
  readonly scanId: string;
  /** 0-based page order. */
  readonly index: number;
  readonly png: Blob;
}

export interface CreateResult {
  readonly id: string;
  /** The stored title (an existing entry keeps its own, e.g. after a rename). */
  readonly title: string;
  /** true = the same content was already in the library (not in the trash); no new composition was written. */
  readonly existing: boolean;
  /** The composition's scan (null for files and recordings). */
  readonly scanId: string | null;
  /** true = the composition went under a scan that already existed, or (`existing`) moved under a scan (L5). */
  readonly addedToScan: boolean;
}

export interface SaveResult {
  readonly rev: number;
  /** false = same content as stored, nothing written. */
  readonly changed: boolean;
  /** The automatic version, if this save wrote one. */
  readonly version: VersionInfo | null;
}

export interface SnapshotResult {
  readonly version: VersionInfo;
  /** false = the latest version already has this content; it is returned instead of a duplicate. */
  readonly created: boolean;
}

// ── rows ──────────────────────────────────────────────────────────────────────────────────────────────────

export interface CompositionRow {
  id: string;
  title: string;
  source: ScoreSource;
  doc: ScoreJson;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  rev: number;
  /** SHA-256 of the musical content (no id / title), see content/content-hash.ts. */
  contentHash: string;
  /** Its scan (`scans.id`); null for files and recordings. */
  scanId: string | null;
  /** 'scan' = trashed together with its scan (`scanToTrash`, L6): `restoreScan` brings it back. null otherwise. */
  trashedWith: 'scan' | null;
  /** createdAt of the newest version — the 5-minute rule reads it without scanning versions. */
  lastVersionAt: number;
  recording?: RecordingRef;
}

/** Append-only. */
export interface VersionRow {
  id: string;
  compositionId: string;
  rev: number;
  doc: ScoreJson;
  contentHash: string;
  createdAt: number;
  reason: VersionReason;
}

export interface ScanRow {
  /** A migrated scan keeps the id of the composition it came from (v3 upgrade). */
  id: string;
  title: string;
  type: ScanType;
  pageCount: number;
  /** SHA-256 over the per-page SHA-256 (content/pages-hash.ts); null = no pages, or not backfilled yet. */
  pagesHash: string | null;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  rev: number;
}

/** Bytes, not Blob: survives every IndexedDB implementation; Chromium moves large values out of line anyway. */
export interface PageRow {
  scanId: string;
  index: number;
  fileName: string;
  png: ArrayBuffer;
  width: number;
  height: number;
  scale: number;
}

/** Append-only history: a new calibration never replaces an old one. `rev` / `deletedAt` since v5 (sync, BV-34 delete). */
export interface CalibrationRow {
  id: string;
  instrumentId: string;
  createdAt: number;
  sourceName: string;
  calibration: RecordingCalibration;
  rev: number;
  deletedAt: number | null;
}

/** A bandura (v5). The def fields as `InstrumentDef`; layout and geometry are not stored (D39). */
export interface InstrumentRow extends InstrumentDef {
  createdAt: number;
  updatedAt: number;
  rev: number;
  deletedAt: number | null;
  /** The calibration that plays (BV-34 «Зробити поточним»); null = the newest one. */
  activeCalibrationId: string | null;
}

/** App settings that sync with the library (N1). */
export interface Settings {
  /** The bandura that plays; may point at a deleted or missing row — readers fall back (critic #10). */
  activeInstrumentId: string;
}

export interface SettingRow<K extends keyof Settings = keyof Settings> {
  key: K;
  value: Settings[K];
  rev: number;
  updatedAt: number;
}
