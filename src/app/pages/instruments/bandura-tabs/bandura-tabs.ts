import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import type { BanduraState } from '../../../../core/library';
import { WizardLauncher } from '../../../bandura-wizard/wizard-launcher';
import { InstrumentSession } from '../../../instrument/instrument-session';
import { RecordingRecognizer } from '../../../transcription/recording-recognizer';
import { Confirm } from '../../../ui/confirm/confirm';
import { Menu } from '../../../ui/menu/menu';
import { RenameField } from '../../../ui/rename-field/rename-field';
import { calibrateLabel, deleteQuestion, metaLine } from '../wording';

/**
 * The banduras as tabs (D38, W9) + the meta line of the viewed one (I14). A tab only shows a bandura (`selected` → the
 * page's requestedId, I1); «Зробити активною» makes it play. «⋯» per tab: «Зробити активною» (not on the active one),
 * «Перейменувати» (inline RenameField, I5), «Калібрувати» / «Перекалібрувати» (the bandura wizard for that bandura, W4;
 * its tab is shown), «Видалити» (asks first, W10 / I4; disabled on the last bandura and while its strings are being
 * measured). «+ Додати бандуру» opens the wizard for a new bandura (BV-14; WizardLauncher).
 */
@Component({
  selector: 'app-bandura-tabs',
  imports: [Menu, RenameField],
  templateUrl: './bandura-tabs.html',
  styleUrl: './bandura-tabs.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BanduraTabs {
  /** The bandura shown below the tabs. */
  readonly viewed = input.required<BanduraState>();
  /** A tab was chosen (or a new bandura added): its id. */
  readonly selected = output<string>();

  protected readonly instruments = inject(InstrumentSession);
  private readonly recognizer = inject(RecordingRecognizer);
  private readonly launcher = inject(WizardLauncher);
  private readonly confirm = inject(Confirm);

  /** The tab whose name is being edited. */
  protected readonly renaming = signal<string | null>(null);
  protected readonly meta = computed(() => metaLine(this.viewed()));
  protected readonly calibrateLabel = calibrateLabel;
  /** Per bandura id: why «Видалити» is off — the last bandura, or its strings are being measured now; '' = allowed. */
  protected readonly deleteBlock = computed(() => {
    const all = this.instruments.banduras();
    const measuring = this.recognizer.busy() === 'calibrate' ? this.recognizer.panelBandura().def.id : null;
    const why = (id: string) => (all.length <= 1 ? 'Остання бандура' : id === measuring ? 'Іде калібрування цієї бандури' : '');
    return new Map(all.map((b) => [b.def.id, why(b.def.id)]));
  });

  protected makeActive(id: string): void {
    void this.instruments.setActive(id);
  }

  protected calibrate(id: string): void {
    this.selected.emit(id);
    this.launcher.open({ kind: 'recalibrate', id });
  }

  protected async rename(id: string, name: string): Promise<void> {
    await this.instruments.rename(id, name);
    this.renaming.set(null);
  }

  protected async remove(b: BanduraState): Promise<void> {
    const question = deleteQuestion(b, this.instruments.banduras(), this.instruments.activeId());
    if (await this.confirm.ask(question)) await this.instruments.remove(b.def.id);
  }

  protected add(): void {
    this.launcher.open({ kind: 'new' });
  }
}
