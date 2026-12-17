import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { CreateResult, ScanType } from '../../core/library';
import type { Score } from '../../core/score';
import { InstrumentSession } from '../instrument/instrument-session';
import { LibrarySession } from '../library/library-session';
import { ScanImport, type ScanResult } from '../scan/scan-import';
import { PlayerSession } from '../session/player-session';
import { RecordingRecognizer, type RecordingResult } from '../transcription/recording-recognizer';
import { libraryRows } from './library-list';

/** Where the «Відкрити» dialog is (O6). 'picking' and 'working' come from the running job's phase. */
export type OpenStep = 'choose' | 'scan-type' | 'picking' | 'working' | 'library';

/** What the «Відкрити» button shows about a recognition (O7): running, or how a hidden one ended. */
export type OpenJob =
  | { readonly state: 'running'; readonly kind: 'scan' | 'recording'; readonly text: string }
  | { readonly state: 'done'; readonly title: string; readonly compositionId: string }
  | { readonly state: 'failed'; readonly message: string }
  | null;

/** Why nothing can start now (O11): a scan, a recording or a calibration is running. */
export type OpenBlock = 'scan' | 'recording' | 'calibrate' | null;

/** O12: the pages are a known scan whose stored type differs from the one chosen. */
export function knownPagesNotice(stored: ScanType): string {
  return `Ці сторінки вже в бібліотеці як ${stored === 'exercise' ? 'вправа' : 'композиція'} — тип не змінено`;
}

const GONE_TEXT = 'Цього запису вже немає в бібліотеці.';
const NOT_SAVED_TEXT = 'Не вдалося зберегти в бібліотеку.';

/**
 * «Відкрити» (BV-12, plan: .claude/new-feature-planning/open-dialog/plan.md): one dialog for Скан / Файл / Запис /
 * З бібліотеки / Демо, on both pages. This service owns its state; <app-open-dialog> and <app-open-button> only show it.
 *
 *   steps     show() → 'choose' (or the running job, O11) ─┬─ chooseScan → 'scan-type' (type, O2) → startScan
 *                                                         ├─ startRecording                              ┐
 *                                                         │     'picking' (OS dialog) → 'working' (progress, «Скасувати»,
 *                                                         │     «Сховати» = hide) → closed                  ┘
 *                                                         ├─ openFile / openDemo → loaded → «Композиція», closed
 *                                                         └─ openLibrary → 'library' (rows, query) → openEntry
 *             back() from 'scan-type' / 'library'; OS dialog cancelled → the step it came from (O6)
 *   jobs      ScanImport / RecordingRecognizer recognize and return a result; this service decides what happens:
 *               shown when it ends (O4)  flush edits → player → library → align (scan, D19) → «Композиція», closed
 *               hidden (O7)              library only, the player is untouched; `job` = done (→ openDone) or failed
 *               cancelled (O8)           → 'choose', no error;  failed → the error in the dialog, stays on 'choose'
 *             The stored type of known pages wins over the chosen one → `notice` (O12)
 *   guards    one start at a time (`canStart`: `starting`, a running job, a calibration — `blockedBy`); «Запис…»
 *             needs the active bandura's calibration (`canRecord`, O13)
 *   errors    `error` is PlayerSession.error (cleared on show); navigation only when it is null (O14)
 */
@Injectable({ providedIn: 'root' })
export class OpenFlow {
  private readonly session = inject(PlayerSession);
  private readonly lib = inject(LibrarySession);
  private readonly scan = inject(ScanImport);
  private readonly recognizer = inject(RecordingRecognizer);
  private readonly instruments = inject(InstrumentSession);
  private readonly router = inject(Router);

  /** Скан and Запис need the Electron bridge (O9). */
  readonly desktop = this.scan.available;

  private readonly shown = signal(false);
  readonly visible = this.shown.asReadonly();
  private readonly at = signal<'choose' | 'scan-type' | 'library'>('choose');
  /** The flow's own recognition job, from start until its result was handled. */
  private readonly running = signal<'scan' | 'recording' | null>(null);
  private readonly ended = signal<Exclude<OpenJob, { state: 'running' }>>(null);
  private readonly starting = signal(false);
  private readonly noticeText = signal<string | null>(null);

  /** The scan type switch (D27, O2). */
  readonly scanType = signal<ScanType>('composition');
  /** The library list's search field. */
  readonly query = signal('');
  readonly error = this.session.error.asReadonly();
  /** O12; kept until the next start or `dismissJob`. */
  readonly notice = this.noticeText.asReadonly();

  readonly step = computed<OpenStep>(() => {
    const kind = this.running();
    if (kind) return (kind === 'scan' ? this.scan.phase() : this.recognizer.phase()) === 'picking' ? 'picking' : 'working';
    return this.at();
  });

  readonly job = computed<OpenJob>(() => {
    const kind = this.running();
    if (kind) return { state: 'running', kind, text: kind === 'scan' ? this.scan.progressText() : this.recognizer.progressText() };
    return this.ended();
  });

  readonly blockedBy = computed<OpenBlock>(() => {
    const r = this.recognizer.busy();
    if (r === 'calibrate') return 'calibrate';
    if (r === 'transcribe') return 'recording';
    return this.scan.busy() ? 'scan' : null;
  });

  readonly canStart = computed(() => !this.starting() && !this.running() && !this.blockedBy());
  /** «Запис…» needs a calibration of the active bandura (O13). */
  readonly canRecord = computed(() => !!this.instruments.calibration());
  /** «З бібліотеки…» (O10). */
  readonly rows = computed(() => libraryRows(this.lib.shelf(), this.lib.currentId(), this.query()));

  /** Opens the dialog: on the running job if there is one (O11), else on 'choose'. */
  show(): void {
    this.session.error.set(null);
    this.query.set('');
    this.at.set('choose');
    if (!this.running()) this.scanType.set('composition');
    this.shown.set(true);
  }

  /** Close, or «Сховати» while a job runs (it goes on in the background, O7). */
  hide(): void {
    this.shown.set(false);
  }

  back(): void {
    if (!this.running()) this.at.set('choose');
  }

  chooseScan(): void {
    if (!this.running()) this.at.set('scan-type');
  }

  openLibrary(): void {
    if (this.running()) return;
    this.query.set('');
    this.at.set('library');
    void this.lib.refresh();
  }

  async startScan(): Promise<void> {
    if (!this.canStart()) return;
    this.begin('scan');
    try {
      await this.scanEnded(await this.scan.open({ scanType: this.scanType() }));
    } finally {
      this.running.set(null);
    }
  }

  async startRecording(): Promise<void> {
    if (!this.canStart()) return;
    this.begin('recording');
    try {
      await this.recordingEnded(await this.recognizer.openRecording());
    } finally {
      this.running.set(null);
    }
  }

  openFile(file: File): Promise<void> {
    return this.quick(async () => {
      await this.lib.flushEdits();
      await this.lib.openFile(file);
      return true;
    });
  }

  openDemo(): Promise<void> {
    return this.quick(async () => {
      await this.lib.flushEdits();
      await this.session.openDemo();
      return true;
    });
  }

  /** A library row: the stored doc, no recognition (O3). Gone → an error line and a fresh list. */
  openEntry(id: string): Promise<void> {
    return this.quick(async () => {
      if (await this.lib.open(id)) return true;
      if (!this.session.error()) this.session.error.set(GONE_TEXT);
      await this.lib.refresh();
      return false;
    });
  }

  cancelJob(): void {
    const kind = this.running();
    if (kind === 'scan') this.scan.cancel();
    else if (kind === 'recording') this.recognizer.cancel();
  }

  /** The chip's «Готово: <title> — Відкрити». */
  async openDone(): Promise<void> {
    const j = this.ended();
    if (j?.state !== 'done') return;
    this.ended.set(null);
    await this.openEntry(j.compositionId);
  }

  dismissJob(): void {
    this.ended.set(null);
    this.noticeText.set(null);
  }

  private begin(kind: 'scan' | 'recording'): void {
    this.running.set(kind);
    this.ended.set(null);
    this.noticeText.set(null);
    this.session.error.set(null);
  }

  private async scanEnded(r: ScanResult): Promise<void> {
    if (r.kind !== 'ok') return this.notOk(r, 'scan-type');
    const extra = { ...(r.pages ? { pages: r.pages } : {}), scanType: r.scanType };
    const { shown, created } = await this.deliver(r.title, r.score, extra);
    if (created?.scanId) {
      const stored = this.lib.shelf().scans.find((s) => s.id === created.scanId)?.type;
      if (stored && stored !== r.scanType) this.noticeText.set(knownPagesNotice(stored));
    }
    if (!shown) return;
    this.scan.alignAfterLoad(r.score, r.report);
    await this.arrive();
  }

  private async recordingEnded(r: RecordingResult): Promise<void> {
    if (r.kind !== 'ok') return this.notOk(r, 'choose');
    if ((await this.deliver(r.title, r.score, { recording: r.recording })).shown) await this.arrive();
  }

  private notOk(r: Exclude<ScanResult | RecordingResult, { kind: 'ok' }>, pickedFrom: 'choose' | 'scan-type'): void {
    this.at.set(r.kind === 'picked-none' ? pickedFrom : 'choose');
    if (r.kind !== 'failed') return;
    if (this.shown()) this.session.error.set(r.message);
    else this.ended.set({ state: 'failed', message: r.message });
  }

  /** Shown: into the player, then the library (O4). Hidden: the library only, `job` = done / failed (O7). */
  private async deliver(title: string, score: Score, extra: Parameters<LibrarySession['keep']>[2]): Promise<{ shown: boolean; created: CreateResult | null }> {
    this.at.set('choose');
    const shown = this.shown();
    if (shown) {
      await this.lib.flushEdits();
      this.session.load(title, score);
    }
    const created = await this.lib.keep(score, title, extra);
    if (!shown) {
      this.ended.set(created ? { state: 'done', title: created.title, compositionId: created.id } : { state: 'failed', message: this.session.error() ?? NOT_SAVED_TEXT });
    }
    return { shown, created };
  }

  /** File, demo, library entry: one at a time, then «Композиція» unless it failed. */
  private async quick(work: () => Promise<boolean>): Promise<void> {
    if (!this.canStart()) return;
    this.starting.set(true);
    this.session.error.set(null);
    this.noticeText.set(null);
    let ok = false;
    try {
      ok = await work();
    } finally {
      this.starting.set(false);
    }
    if (ok) await this.arrive();
  }

  /** O14: only without an error; the dialog closes. */
  private async arrive(): Promise<void> {
    if (this.session.error()) return;
    this.shown.set(false);
    this.at.set('choose');
    await this.router.navigate(['/composition']);
  }
}
