import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, viewChild } from '@angular/core';
import { STRING_COUNT } from '../../../../core/instrument';
import { hzLabel, midiLabel } from '../../../pages/instruments/wording';
import { FrameClock } from '../../../transport/frame-clock';
import { Menu } from '../../../ui/menu/menu';
import { BanduraWizard } from '../../bandura-wizard';
import { NOTE_OPTIONS, deviceLabel } from '../wording';

/**
 * Step 2 «Запис струн» (W2, W9, X6): the 21 rows (click = select; «Записати» then records only that row) and the take
 * panel of the selected row: its expected note (the prior, W13 — setting it marks the note ✎), the level meter (read
 * from `BanduraWizard.level()` every frame while a take runs, written straight to the DOM), what to do now
 * («Щипніть…» / «Слухаю…»), «Записати» / «Зупинити». Above: the locked microphone, «Почати спочатку», «Заповнити з
 * запису 1 → 21…» (file / the recorder's last take) and the banner after a fill.
 */
@Component({
  selector: 'app-wizard-strings-step',
  imports: [Menu],
  templateUrl: './strings-step.html',
  styleUrl: './strings-step.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StringsStep {
  protected readonly wizard = inject(BanduraWizard);
  private readonly clock = inject(FrameClock);
  private readonly bar = viewChild<ElementRef<HTMLElement>>('bar');

  protected readonly strings = STRING_COUNT;
  protected readonly notes = NOTE_OPTIONS;
  protected readonly midiLabel = midiLabel;
  protected readonly hzLabel = hzLabel;
  protected readonly row = computed(() => this.wizard.rows()[this.wizard.selected() - 1]);
  protected readonly device = computed(() => deviceLabel(this.wizard.devices(), this.wizard.deviceId()));
  /** The microphone is open: the meter moves. */
  private readonly live = computed(() => ['starting', 'pluck', 'listening'].includes(this.wizard.phase().kind));

  constructor() {
    effect((onCleanup) => {
      if (!this.live()) return;
      const stop = this.clock.onFrame(() => this.showLevel(this.wizard.level()));
      onCleanup(() => {
        stop();
        this.showLevel(0);
      });
    });
  }

  protected setNote(order: number, select: HTMLSelectElement): void {
    this.wizard.setNote(order, Number(select.value));
  }

  private showLevel(fraction: number): void {
    const bar = this.bar()?.nativeElement;
    if (bar) bar.style.width = `${Math.round(fraction * 1000) / 10}%`;
  }
}
