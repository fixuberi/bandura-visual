import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { scoreFromScan, type ScanReport } from '../../core/recognition';
import type { ScanPageInput, ScanType } from '../../core/library';
import type { Score } from '../../core/score';
import type { RecognizedPage, RecognizeError, RecognizeProgress } from '../desktop/desktop-api';
import { EditSession } from '../editing/edit-session';
import { PlayerSession } from '../session/player-session';

/** D19 (proposed): вирівнювати стани за голівками одразу після імпорту скану. */
export const ALIGN_ON_IMPORT = true;

/** 'picking' = the OS page dialog is open; 'running' = pages were chosen (first progress event or the result). */
export type ScanPhase = 'idle' | 'picking' | 'running';

/** How `open` ended. Nothing is loaded or saved: the caller (app/open OpenFlow) decides. */
export type ScanResult =
  /** The OS dialog was closed without pages. */
  | { readonly kind: 'picked-none' }
  /** «Скасувати», also when the result arrived after it (late cancel, critic #6). */
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string }
  | {
      readonly kind: 'ok';
      readonly score: Score;
      readonly title: string;
      /** PNG of every page, or undefined when some page has none (tif / bmp): then no pages are stored. */
      readonly pages?: ScanPageInput[];
      readonly report: ScanReport;
      /** The type asked for (D27); a known scan keeps its stored one (O12). */
      readonly scanType: ScanType;
    };

/**
 * «Скан…»: main shows the OS page dialog and recognizes the pages (Audiveris); here the MusicXML becomes a Score
 * (core/recognition `scoreFromScan`) with the pages (PNG as Audiveris saw them). Electron only (window.banduraDesktop).
 *   open({scanType})   phase 'picking' → 'running' (first progress event) → a `ScanResult`. One job at a time: a second
 *                      call while busy fails without reaching main
 *   cancel()           asks main to stop; whatever arrives after it is 'cancelled'. Before the pages are chosen main
 *                      has nothing to stop yet, so the first progress event repeats the request
 *   alignAfterLoad     notes with note-head boxes (core/recognition note-boxes, from the .omr): after the piece was loaded
 *                      and saved, the staves of each system are aligned by the heads' x (D19, proposed: pp. 1-3 «Про
 *                      Супруна» 80.7% → 92.7% strict). A normal EditSession edit: «Скасувати» brings back Audiveris' raw
 *                      result, and the library keeps that as the 'create' version.
 */
@Injectable({ providedIn: 'root' })
export class ScanImport {
  private readonly session = inject(PlayerSession);
  private readonly edit = inject(EditSession);
  private readonly api = window.banduraDesktop;

  readonly available = !!this.api;
  readonly phase = signal<ScanPhase>('idle');
  readonly busy = computed(() => this.phase() !== 'idle');
  private readonly progress = signal<RecognizeProgress | null>(null);
  readonly progressText = computed(() => {
    const phase = this.phase();
    if (phase === 'idle') return '';
    if (phase === 'picking') return 'Вибір сторінок…';
    const p = this.progress();
    if (!p) return 'Розпізнаю…';
    return p.phase === 'prepare' ? `Готую сторінку ${p.page} з ${p.total}…` : `Розпізнаю сторінку ${p.page} з ${p.total}…`;
  });
  private cancelRequested = false;

  constructor() {
    if (this.api) {
      const off = this.api.onRecognizeProgress((p) => {
        if (this.phase() === 'idle') return;
        this.progress.set(p);
        this.phase.set('running'); // progress only comes after the pages were chosen
        if (this.cancelRequested) void this.api!.cancelRecognize(); // cancelled while main had nothing to stop
      });
      inject(DestroyRef).onDestroy(off);
    }
  }

  async open({ scanType }: { scanType: ScanType }): Promise<ScanResult> {
    if (!this.api) return { kind: 'failed', message: 'Скан розпізнається лише в застосунку.' };
    if (this.busy()) return { kind: 'failed', message: describeError({ kind: 'busy' }) };
    this.phase.set('picking');
    this.progress.set(null);
    this.cancelRequested = false;
    try {
      const result = await this.api.recognizeScan();
      if (!result) return this.cancelRequested ? { kind: 'cancelled' } : { kind: 'picked-none' };
      this.phase.set('running');
      if (this.cancelRequested) return { kind: 'cancelled' };
      if (!result.ok) return result.error.kind === 'cancelled' ? { kind: 'cancelled' } : { kind: 'failed', message: describeError(result.error) };
      const first = result.pages[0]?.fileName ?? '';
      const { score, report } = scoreFromScan(
        result.pages.map((p) => ({ parts: p.musicXml, omrSheet: p.omrSheet, image: p.image })),
        { firstFileName: first },
      );
      console.info(
        `[scan] ${report.pages} стор., систем ${report.systems} (${report.systemsPerPage.join('+')}), нот ${report.notes} (голос ${report.voiceNotes}), з рамкою ${report.boxedNotes}, відкинуто станів ${report.droppedStaves}`,
      );
      const pages = scanPages(result.pages);
      return { kind: 'ok', score, title: score.title || 'Скан', ...(pages ? { pages } : {}), report, scanType };
    } catch (e) {
      return this.cancelRequested ? { kind: 'cancelled' } : { kind: 'failed', message: `Не вдалося обробити скан: ${e instanceof Error ? e.message : String(e)}` };
    } finally {
      this.phase.set('idle');
      this.progress.set(null);
      this.cancelRequested = false;
    }
  }

  /** No-op without a job. */
  cancel(): void {
    if (!this.busy()) return;
    this.cancelRequested = true;
    void this.api?.cancelRecognize();
  }

  /**
   * D19: aligns the staves by the note heads if the scan has boxed notes and `score` is the playing piece (call it
   * after loading and saving). true = something was moved.
   */
  alignAfterLoad(score: Score, report: ScanReport): boolean {
    console.info(`[scan] без струни: ${this.session.piece()?.timeline.missing.length ?? 0}`);
    if (!ALIGN_ON_IMPORT || report.boxedNotes === 0 || this.session.piece()?.score !== score) return false;
    const aligned = this.edit.apply({ kind: 'align', ids: 'all', reference: 'auto' });
    console.info(`[scan] вирівняно стани за голівками: ${aligned ? 'так' : 'нічого змінювати'}`);
    return aligned;
  }
}

/** Всі сторінки з PNG — або жодної: індекс сторінки в бібліотеці = номер сторінки скану. */
function scanPages(pages: readonly RecognizedPage[]): ScanPageInput[] | undefined {
  if (!pages.every((p) => p.image)) {
    console.info('[scan] не всі сторінки мають PNG (tif/bmp) — сторінки в бібліотеку не збережено');
    return undefined;
  }
  return pages.map((p) => ({ fileName: p.fileName, ...p.image! }));
}

function describeError(e: RecognizeError): string {
  switch (e.kind) {
    case 'engine-missing':
      return 'Рушій розпізнавання (Audiveris) не знайдено. Покладіть його в engines/audiveris/runtime — див. engines/audiveris/README.md.';
    case 'busy':
      return 'Розпізнавання вже триває.';
    case 'cancelled':
      return 'Розпізнавання скасовано.';
    case 'page-failed': {
      const log = e.log ? `\n${e.log.split('\n').slice(-6).join('\n')}` : '';
      return `Не вдалося розпізнати сторінку ${e.page} («${e.fileName}»): ${e.message}${log}`;
    }
  }
}
