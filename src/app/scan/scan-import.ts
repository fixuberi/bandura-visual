import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { scoreFromScan } from '../../core/recognition';
import type { RecognizeError, RecognizeProgress } from '../desktop/desktop-api';
import { PlayerSession } from '../session/player-session';

/**
 * «Відкрити скан…»: main показує діалог і розпізнає сторінки (Audiveris), тут із MusicXML збирається Score
 * (core/recognition) і вантажиться в плеєр, як будь-який інший файл. Лише в Electron (window.banduraDesktop).
 */
@Injectable({ providedIn: 'root' })
export class ScanImport {
  private readonly session = inject(PlayerSession);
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

  constructor() {
    if (this.api) {
      const off = this.api.onRecognizeProgress((p) => this.progress.set(p));
      inject(DestroyRef).onDestroy(off);
    }
  }

  async open(): Promise<void> {
    if (!this.api || this.busy()) return;
    this.busy.set(true);
    this.progress.set(null);
    try {
      const result = await this.api.recognizeScan();
      if (!result) return; // діалог закрито
      if (!result.ok) {
        if (result.error.kind !== 'cancelled') this.session.error.set(describeError(result.error));
        return;
      }
      const first = result.pages[0]?.fileName ?? '';
      const { score, report } = scoreFromScan(
        result.pages.map((p) => p.musicXml),
        { firstFileName: first },
      );
      console.info(
        `[scan] ${report.pages} стор., систем ${report.systems} (${report.systemsPerPage.join('+')}), нот ${report.notes} (голос ${report.voiceNotes}), відкинуто станів ${report.droppedStaves}`,
      );
      this.session.load(`${score.title || 'Скан'} (скан)`, score);
      console.info(`[scan] без струни: ${this.session.piece()?.timeline.missing.length ?? 0}`);
    } catch (e) {
      this.session.error.set(`Не вдалося обробити скан: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      this.busy.set(false);
      this.progress.set(null);
    }
  }

  cancel(): void {
    void this.api?.cancelRecognize();
  }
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
