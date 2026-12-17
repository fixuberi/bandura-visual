import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { InstrumentSession } from '../../instrument/instrument-session';
import { PlayerSession } from '../../session/player-session';
import { CalibrationPanel } from '../../transcription/calibration-panel/calibration-panel';
import { RecordingRecognizer } from '../../transcription/recording-recognizer';
import { BanduraTabs } from './bandura-tabs/bandura-tabs';
import { CalibrationHistory } from './calibration-history/calibration-history';
import { StringsTable } from './strings-table/strings-table';

/**
 * «Інструменти» (BV-34): the banduras, one shown at a time. How it works:
 *
 *   viewed        `requestedId` (a tab click, a new bandura) → `viewed` = InstrumentSession.bandura(requestedId): the
 *                 active one when nothing was chosen or the chosen one is gone (deleted, I1 / critic #3). Viewing never
 *                 changes what plays; only «Зробити активною» does (InstrumentSession.setActive).
 *   bandura-tabs/ tabs with «активна», «⋯» (make active, rename, (re)calibrate, delete), «+ Додати бандуру», and the meta
 *                 line of the viewed bandura (I14) with «Зробити активною» / «Калібрувати» on a non-active one.
 *   strings-table/        the viewed bandura's 21 strings: note, sounding pitch, preset vs measured Hz, cents (I6, I7).
 *   calibration-history/  its calibrations, newest first; «Зробити поточним» pins one (I9, I10).
 *   wording.ts    texts: meta line, plurals, «фа♯4», Hz / cents, the delete question, DEVIATION_LIMIT_CENTS.
 *   dialog        <app-calibration-panel> (transcription/) is hosted here and opens itself from RecordingRecognizer
 *                 `panelOpen` — from a tab (`openPanel(id)`) or from the recorder row (`openPanel()`, target = the active
 *                 bandura: the page then shows the active tab, I12). Below the tabs: the recognizer's progress and the
 *                 player's error line.
 * Not here (yet): the tuner (BV-35) and the bandura drawing (I8).
 */
@Component({
  selector: 'app-instruments-page',
  imports: [BanduraTabs, StringsTable, CalibrationHistory, CalibrationPanel],
  templateUrl: './instruments.html',
  styleUrl: './instruments.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstrumentsPage {
  protected readonly recognizer = inject(RecordingRecognizer);
  protected readonly session = inject(PlayerSession);
  private readonly instruments = inject(InstrumentSession);

  /** The tab the user chose; null = the active bandura. */
  protected readonly requestedId = signal<string | null>(null);
  protected readonly viewed = computed(() => this.instruments.bandura(this.requestedId()));

  constructor() {
    // The recorder row opens the dialog for the active bandura: show that one (I12).
    effect(() => {
      if (this.recognizer.panelOpen() && this.recognizer.panelTarget() === null) {
        this.requestedId.set(untracked(() => this.instruments.activeId()));
      }
    });
  }
}
