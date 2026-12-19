import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { BanduraWizardDialog } from '../../bandura-wizard/dialog/bandura-wizard-dialog';
import { WizardLauncher } from '../../bandura-wizard/wizard-launcher';
import { InstrumentSession } from '../../instrument/instrument-session';
import { PlayerSession } from '../../session/player-session';
import { BanduraTabs } from './bandura-tabs/bandura-tabs';
import { CalibrationHistory } from './calibration-history/calibration-history';
import { StringsTable } from './strings-table/strings-table';
import { Tuner } from './tuner/tuner';

/**
 * «Інструменти» (BV-34): the banduras, one shown at a time. How it works:
 *
 *   viewed        `requestedId` (a tab click, a new bandura) → `viewed` = InstrumentSession.bandura(requestedId): the
 *                 active one when nothing was chosen or the chosen one is gone (deleted, I1 / critic #3). Viewing never
 *                 changes what plays; only «Зробити активною» does (InstrumentSession.setActive).
 *   bandura-tabs/ tabs with «активна», «⋯» (make active, rename, (re)calibrate, delete), «+ Додати бандуру», and the meta
 *                 line of the viewed bandura (I14) with «Зробити активною» / «Калібрувати» on a non-active one.
 *   wizard        «+ Додати бандуру» and «(Пере)калібрувати» go through WizardLauncher (also W5: no banduras); while it has
 *                 a start the page shows <app-bandura-wizard-dialog> (bandura-wizard/dialog, @defer: its own chunk).
 *                 Saved → that bandura's tab is shown, not made active (W7).
 *   strings-table/        the viewed bandura's 21 strings: note, sounding pitch, preset vs measured Hz, cents (I6, I7).
 *   calibration-history/  its calibrations, newest first; «Зробити поточним» pins one (I9, I10).
 *   wording.ts    texts: meta line, plurals, «фа♯4», Hz / cents, the delete question, DEVIATION_LIMIT_CENTS.
 *   Below the tabs: the player's error line.
 *   tuner/        the «Тюнер» card (BV-16): microphone, big string name, cents gauge, 21-string picker. Gets the viewed def
 *                 and is suspended while the wizard is open. Layout: strings + history left, the card 560 px right; below
 *                 ~1400 px the card goes above «Струни» (T17).
 * Not here (yet): the bandura drawing (I8).
 */
@Component({
  selector: 'app-instruments-page',
  imports: [BanduraTabs, StringsTable, CalibrationHistory, Tuner, BanduraWizardDialog],
  templateUrl: './instruments.html',
  styleUrl: './instruments.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class InstrumentsPage {
  protected readonly session = inject(PlayerSession);
  protected readonly launcher = inject(WizardLauncher);
  private readonly instruments = inject(InstrumentSession);

  /** The tab the user chose; null = the active bandura. */
  protected readonly requestedId = signal<string | null>(null);
  protected readonly viewed = computed(() => this.instruments.bandura(this.requestedId()));

  /** The wizard closed; a saved bandura's tab is shown (W7). */
  protected wizardClosed(savedId: string | null): void {
    if (savedId) this.requestedId.set(savedId);
    this.launcher.close();
  }
}
