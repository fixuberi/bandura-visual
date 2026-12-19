import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { InstrumentSession } from '../../../instrument/instrument-session';
import { formatDay, semitonesWord, signedLabel } from '../../../pages/instruments/wording';
import { BanduraWizard } from '../../bandura-wizard';

/**
 * Step 1 «Бандура»: name (must not be empty), transposition (W6: − / + or typed, whole semitones, clamped by the
 * wizard), microphone (X6: disabled after the first take; «Почати спочатку» on step 2 unlocks it). Recalibration shows
 * which calibration is current now (it stays in history); the empty mode (W5) an intro line.
 */
@Component({
  selector: 'app-wizard-name-step',
  templateUrl: './name-step.html',
  styleUrl: './name-step.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NameStep {
  protected readonly wizard = inject(BanduraWizard);
  private readonly instruments = inject(InstrumentSession);

  protected readonly signedLabel = signedLabel;
  protected readonly semitonesWord = semitonesWord;
  /** «Зараз: strings-1-21.wav · 14.12.2026 — …» of a recalibrated bandura with a calibration. */
  protected readonly current = computed(() => {
    const mode = this.wizard.mode();
    const cal = mode.kind === 'recalibrate' ? this.instruments.bandura(mode.id).current : null;
    return cal ? `Зараз: ${cal.sourceName} · ${formatDay(cal.createdAt)} — лишиться в історії калібрувань.` : null;
  });

  /** A typed transposition: «−3», «-3», «+2», «4»; anything else puts the current value back. */
  protected typeTransposition(field: HTMLInputElement): void {
    const text = field.value.trim().replace(/[−–]/g, '-');
    if (/^[+-]?\d+$/.test(text)) this.wizard.setTransposition(Number(text));
    field.value = signedLabel(this.wizard.transposition());
  }
}
