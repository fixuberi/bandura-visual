import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { scoreFromScan } from '../../core/recognition';
import type { ScanPageInput } from '../../core/library';
import type { RecognizedPage, RecognizeError, RecognizeProgress } from '../desktop/desktop-api';
import { EditSession } from '../editing/edit-session';
import { LibrarySession } from '../library/library-session';
import { PlayerSession } from '../session/player-session';

/** D19 (proposed): вирівнювати стани за голівками одразу після імпорту скану. */
export const ALIGN_ON_IMPORT = true;

/**
 * «Відкрити скан…»: main показує діалог і розпізнає сторінки (Audiveris), тут із MusicXML збирається Score
 * (core/recognition) і вантажиться в плеєр, як будь-який інший файл, а потім зберігається в бібліотеку разом зі сторінками
 * (PNG, які бачив Audiveris). Лише в Electron (window.banduraDesktop).
 * Ноти мають рамки голівок (core/recognition note-boxes, з .omr) - тоді одразу після збереження стани кожної системи
 * вирівнюються за x голівок (D19, proposed: стор. 1-3 «Про Супруна» 80,7% -> 92,7% strict). Це звичайна правка
 * EditSession: «Скасувати» повертає сирий результат Audiveris, а в бібліотеці він лишається версією 'create'.
 */
@Injectable({ providedIn: 'root' })
export class ScanImport {
  private readonly session = inject(PlayerSession);
  private readonly library = inject(LibrarySession);
  private readonly edit = inject(EditSession);
  private readonly api = window.banduraDesktop;

  readonly available = !!this.api;
  readonly busy = signal(false);
  private readonly progress = signal<RecognizeProgress | null>(null);
  readonly progressText = computed(() => {
    const p = this.progress();
    if (!this.busy()) return '';
    if (!p) return 'Розпізнаю…';
    return p.phase === 'prepare' ? `Готую сторінку ${p.page} з ${p.total}…` : `Розпізнаю сторінку ${p.page} з ${p.total}…`;
  });

  private picked: (() => void) | null = null;

  constructor() {
    if (this.api) {
      const off = this.api.onRecognizeProgress((p) => {
        this.progress.set(p);
        this.firePicked(); // progress only comes after the pages were chosen
      });
      inject(DestroyRef).onDestroy(off);
    }
  }

  /** `onPicked`: called once when pages were chosen (not when the dialog was cancelled), before recognition ends. */
  async open(onPicked?: () => void): Promise<void> {
    if (!this.api || this.busy()) return;
    this.busy.set(true);
    this.progress.set(null);
    this.picked = onPicked ?? null;
    try {
      const result = await this.api.recognizeScan();
      if (!result) return; // діалог закрито
      this.firePicked();
      if (!result.ok) {
        if (result.error.kind !== 'cancelled') this.session.error.set(describeError(result.error));
        return;
      }
      const first = result.pages[0]?.fileName ?? '';
      const { score, report } = scoreFromScan(
        result.pages.map((p) => ({ parts: p.musicXml, omrSheet: p.omrSheet, image: p.image })),
        { firstFileName: first },
      );
      console.info(
        `[scan] ${report.pages} стор., систем ${report.systems} (${report.systemsPerPage.join('+')}), нот ${report.notes} (голос ${report.voiceNotes}), з рамкою ${report.boxedNotes}, відкинуто станів ${report.droppedStaves}`,
      );
      const title = score.title || 'Скан';
      this.session.load(title, score);
      console.info(`[scan] без струни: ${this.session.piece()?.timeline.missing.length ?? 0}`);
      await this.library.keep(score, title, { pages: scanPages(result.pages), scanType: 'composition' }); // type asked in BV-12
      if (ALIGN_ON_IMPORT && report.boxedNotes > 0 && this.session.piece()?.score === score) {
        const aligned = this.edit.apply({ kind: 'align', ids: 'all', reference: 'auto' });
        console.info(`[scan] вирівняно стани за голівками: ${aligned ? 'так' : 'нічого змінювати'}`);
      }
    } catch (e) {
      this.session.error.set(`Не вдалося обробити скан: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy.set(false);
      this.progress.set(null);
      this.picked = null;
    }
  }

  private firePicked(): void {
    const cb = this.picked;
    this.picked = null;
    cb?.();
  }

  cancel(): void {
    void this.api?.cancelRecognize();
  }
}

/** Усі сторінки з PNG — або жодної: індекс сторінки в бібліотеці = номер сторінки скану. */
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
