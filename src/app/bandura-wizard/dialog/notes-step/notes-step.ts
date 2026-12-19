import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { STRING_COUNT } from '../../../../core/instrument';
import { centsLabel, hzLabel, midiLabel, stringsLabel, transpositionLabel } from '../../../pages/instruments/wording';
import { BanduraWizard } from '../../bandura-wizard';
import { NOTE_OPTIONS, changedWarning } from '../wording';

/**
 * Step 3 «Ноти» (W8): a note select per row (default = the suggestion; a hand-set one shows ✎ and the note it replaced),
 * «Звучить» (with the transposition), measured Hz, «Відхилення» vs the reference the string will get (W3 / W10), ⚠ rows
 * > 50 cents (X4, does not block). Below: `checkNotes` messages (their rows' selects turn red; «Зберегти» stays off)
 * and, in a recalibration, the W11 warning line.
 */
@Component({
  selector: 'app-wizard-notes-step',
  templateUrl: './notes-step.html',
  styleUrl: './notes-step.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotesStep {
  protected readonly wizard = inject(BanduraWizard);

  protected readonly notes = NOTE_OPTIONS;
  protected readonly midiLabel = midiLabel;
  protected readonly hzLabel = hzLabel;
  protected readonly centsLabel = centsLabel;
  /** «Бандура 2» · стрій −3 півтони · 21 струна виміряна. */
  protected readonly summary = computed(
    () => `«${this.wizard.name().trim()}» · ${transpositionLabel(this.wizard.transposition())} · ${stringsLabel(STRING_COUNT)} виміряна.`,
  );
  protected readonly warning = computed(() => changedWarning(this.wizard.changed()));

  protected setNote(order: number, select: HTMLSelectElement): void {
    this.wizard.setNote(order, Number(select.value));
  }
}
