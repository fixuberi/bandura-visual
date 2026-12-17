import { Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import { openLibrary, type CreateResult, type Library, type RecordingRef, type ScanPage, type ScanPageInput, type ScanType, type Shelf, type SnapshotResult, type Trash, type VersionInfo } from '../../core/library';
import type { Score } from '../../core/score';
import { PlayerSession } from '../session/player-session';
import { Autosave } from './autosave';

/** The app's library; null where IndexedDB is missing (unit tests in jsdom) — then nothing is saved. */
export const LIBRARY = new InjectionToken<Library | null>('LIBRARY', {
  providedIn: 'root',
  factory: () => (typeof indexedDB === 'undefined' ? null : openLibrary()),
});

const LAST_KEY = 'bandura.lastComposition';

const EMPTY_SHELF: Shelf = { scans: [], files: [], recordings: [] };
const EMPTY_TRASH: Trash = { scans: [], compositions: [] };

/**
 * «Бібліотека» in the app: what is saved and which entry is playing. Opened files and scans are loaded into the
 * player first (nothing waits for storage), then saved (core/library dedups same content) and the piece is marked
 * with its composition id. The demo is never saved. The last opened entry's id lives in localStorage; on start
 * (main.ts) it is reopened, otherwise the demo.
 * Edits (M3a, app/editing) arrive through `edited`: a library entry gets a 'before-edit' version and a debounced save
 * (autosave.ts); the demo and pieces not (yet) saved are edited in memory only. Pending edits are written before
 * opening another entry, restoring a version, «Зберегти версію» and when the page hides.
 * What the «Бібліотека» page shows: `shelf` (scans with their compositions, files, recordings) and `trashed`, both
 * re-read after every change. Composition ops take a composition id, scan ops (`…Scan`) a scan id.
 * Errors go to PlayerSession.error, like every other error (shown on both pages).
 */
@Injectable({ providedIn: 'root' })
export class LibrarySession {
  private readonly session = inject(PlayerSession);
  private readonly library = inject(LIBRARY);

  readonly available = !!this.library;
  private readonly shelfRead = signal<Shelf>(EMPTY_SHELF);
  private readonly trashRead = signal<Trash>(EMPTY_TRASH);
  /** The active library, grouped (core/library `shelf()`). */
  readonly shelf = this.shelfRead.asReadonly();
  /** The trash (core/library `trash()`). */
  readonly trashed = this.trashRead.asReadonly();
  /** Entries in the trash: scans (with what went along) + compositions trashed alone. */
  readonly trashCount = computed(() => this.trashed().scans.length + this.trashed().compositions.length);
  readonly currentId = computed(() => this.session.piece()?.compositionId ?? null);
  private readonly autosave = this.library
    ? new Autosave(this.library, (what, e) => this.session.error.set(`Бібліотека: не вдалося ${what}: ${e instanceof Error ? e.message : String(e)}`))
    : null;

  constructor() {
    if (this.autosave && typeof window !== 'undefined') window.addEventListener('pagehide', () => void this.autosave!.flush());
  }

  /** The loaded piece was edited (`firstSinceOpen`: the first edit since it was opened). No-op for the demo. */
  edited(score: Score, firstSinceOpen: boolean): void {
    const id = this.currentId();
    if (id && this.autosave) this.autosave.edited(id, score, firstSinceOpen);
  }

  /** Writes pending edits now. */
  flushEdits(): Promise<void> {
    return this.autosave?.flush() ?? Promise.resolve();
  }

  async refresh(): Promise<void> {
    if (!this.library) return;
    await this.guard('прочитати бібліотеку', async () => {
      const [shelf, trashed] = await Promise.all([this.library!.shelf(), this.library!.trash()]);
      this.shelfRead.set(shelf);
      this.trashRead.set(trashed);
    });
  }

  /** «Відкрити файл…»: play it, then keep it. */
  async openFile(file: File): Promise<void> {
    const score = await this.session.openFile(file);
    if (score) await this.keep(score, file.name.replace(/\.[^.]+$/, '') || file.name);
  }

  /**
   * Saves a piece (file, scan or transcribed recording). If it is the playing one (same Score object) it is marked
   * as the current entry and remembered for the next start; a piece kept in the background (O7) changes neither.
   * null = no library or the save failed (the error is in PlayerSession.error).
   */
  async keep(
    score: Score,
    title: string,
    extra: { pages?: readonly ScanPageInput[]; scanType?: ScanType; recording?: RecordingRef } = {},
  ): Promise<CreateResult | null> {
    if (!this.library) return null;
    return (
      (await this.guard('зберегти в бібліотеку', async () => {
        const created = await this.library!.create(score, { title, ...extra });
        if (this.session.piece()?.score === score) {
          this.session.attachComposition(score, created.id, created.title);
          remember(created.id);
        }
        await this.refresh();
        return created;
      })) ?? null
    );
  }

  async open(id: string): Promise<boolean> {
    if (!this.library) return false;
    return (
      (await this.guard('відкрити з бібліотеки', async () => {
        await this.flushEdits();
        const c = await this.library!.get(id);
        if (!c) return false;
        this.session.load(c.title, c.score, c.id);
        remember(c.id);
        return true;
      })) ?? false
    );
  }

  /** On start: the last opened entry (if it still exists and is not in the trash), else the demo. */
  async reopenLast(): Promise<void> {
    const id = recall();
    const c = id && this.library ? await this.library.get(id).catch(() => null) : null;
    if (c && c.deletedAt === null) await this.open(c.id);
    else await this.session.openDemo();
    await this.refresh();
  }

  async rename(id: string, title: string): Promise<void> {
    await this.guard('перейменувати', async () => {
      await this.library!.rename(id, title);
      const piece = this.session.piece();
      if (piece?.compositionId === id) this.session.attachComposition(piece.score, id, title.trim());
      await this.refresh();
    });
  }

  moveToTrash(id: string): Promise<void> {
    return this.change('перемістити в кошик', () => this.library!.moveToTrash(id));
  }

  restoreFromTrash(id: string): Promise<void> {
    return this.change('відновити з кошика', () => this.library!.restoreFromTrash(id));
  }

  purge(id: string): Promise<void> {
    return this.change('видалити назавжди', () => this.library!.purge(id));
  }

  renameScan(scanId: string, title: string): Promise<void> {
    return this.change('перейменувати скан', () => this.library!.renameScan(scanId, title));
  }

  /** «Зробити вправою» / «Зробити композицією». */
  setScanType(scanId: string, type: ScanType): Promise<void> {
    return this.change('змінити тип скану', () => this.library!.setScanType(scanId, type));
  }

  /** The scan with its active compositions. */
  scanToTrash(scanId: string): Promise<void> {
    return this.change('перемістити скан у кошик', () => this.library!.scanToTrash(scanId));
  }

  restoreScan(scanId: string): Promise<void> {
    return this.change('відновити скан з кошика', () => this.library!.restoreScan(scanId));
  }

  /** The scan, its pages, all its compositions and their versions. */
  purgeScan(scanId: string): Promise<void> {
    return this.change('видалити скан назавжди', () => this.library!.purgeScan(scanId));
  }

  /** Stored scan pages of an entry (PNG Blobs, as Audiveris saw them); [] for files and without a library. */
  async pages(id: string): Promise<ScanPage[]> {
    if (!this.library) return [];
    return (await this.guard('прочитати сторінки скану', () => this.library!.pages(id))) ?? [];
  }

  /** Whether «Показати файл» can work: only in Electron. */
  get canShowFile(): boolean {
    return !!window.banduraDesktop;
  }

  /** «Показати файл»: reveals a recording's audio file in the file manager. */
  async showFile(path: string): Promise<void> {
    const api = window.banduraDesktop;
    if (!api) return;
    try {
      if (!(await api.showRecordingFile(path))) this.session.error.set('Файл запису не знайдено.');
    } catch (e) {
      this.session.error.set(`Не вдалося показати файл: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async history(id: string): Promise<VersionInfo[]> {
    return (await this.guard('прочитати версії', () => this.library!.history(id))) ?? [];
  }

  /** The restored state replaces the current one in the library; if it is playing, the player reloads it. */
  async restoreVersion(id: string, versionId: string): Promise<void> {
    await this.guard('відновити версію', async () => {
      await this.flushEdits();
      const c = await this.library!.restoreVersion(id, versionId);
      if (this.currentId() === id) this.session.load(c.title, c.score, c.id);
      await this.refresh();
    });
  }

  /** «Зберегти версію» of the playing entry. */
  async saveVersion(): Promise<SnapshotResult | null> {
    const id = this.currentId();
    if (!id) return null;
    return (
      (await this.guard('зберегти версію', async () => {
        await this.flushEdits();
        return this.library!.snapshot(id, 'manual');
      })) ?? null
    );
  }

  /** A change of the library, then the lists are read again. */
  private async change(what: string, work: () => Promise<void>): Promise<void> {
    if (!this.library) return;
    await this.guard(what, async () => {
      await work();
      await this.refresh();
    });
  }

  private async guard<T>(what: string, work: () => Promise<T>): Promise<T | undefined> {
    try {
      return await work();
    } catch (e) {
      this.session.error.set(`Бібліотека: не вдалося ${what}: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  }
}

function remember(id: string): void {
  try {
    localStorage.setItem(LAST_KEY, id);
  } catch {
    // storage blocked: the app just starts with the demo next time
  }
}

function recall(): string | null {
  try {
    return localStorage.getItem(LAST_KEY);
  } catch {
    return null;
  }
}
