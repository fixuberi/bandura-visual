import { ChangeDetectionStrategy, Component, ElementRef, computed, effect, inject, viewChild } from '@angular/core';
import type { MeasuredString } from '../../../core/recognition/recording';
import { InstrumentSession } from '../../instrument/instrument-session';
import { formatDate } from '../../library/wording';
import { RecordingRecognizer } from '../recording-recognizer';

/**
 * The «Калібрування струн — «name»» modal <dialog> (F15), hosted on the «Інструменти» page; it has no button of its own
 * (I12): it opens itself when RecordingRecognizer.panelOpen turns true (`openPanel(id?)` from the page, or the recorder
 * row's «Калібрувати за цим записом» → the active bandura). Measure strings 1 → 21 from the last take of «Запис» or from
 * a WAV, show per string the measured Hz and cents vs the reference (rows out of range / out of order marked);
 * «Зберегти» makes it that bandura's current calibration and closes the dialog (I13).
 * Whose: the pending result's bandura if there is one, else the recognizer's `panelBandura` (target or active). The
 * work is in RecordingRecognizer; banduras and their calibrations in InstrumentSession.
 */
@Component({
  selector: 'app-calibration-panel',
  templateUrl: './calibration-panel.html',
  styleUrl: './calibration-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalibrationPanel {
  protected readonly rec = inject(RecordingRecognizer);
  protected readonly instruments = inject(InstrumentSession);
  protected readonly date = formatDate;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  /** The bandura the dialog is about: the pending result's, else the panel target (or the active one). */
  protected readonly bandura = computed(() => {
    const p = this.rec.pending();
    return p ? this.instruments.bandura(p.instrumentId) : this.rec.panelBandura();
  });
  protected readonly name = computed(() => this.rec.pending()?.name ?? this.bandura().def.name);
  /** A saved calibration plays at once only on the active bandura. */
  protected readonly active = computed(() => this.bandura().def.id === this.instruments.activeId());

  constructor() {
    effect(() => {
      if (!this.rec.panelOpen()) return;
      const d = this.dialog().nativeElement;
      if (d.open) return;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    });
  }

  protected close(): void {
    const d = this.dialog().nativeElement;
    if (typeof d.close === 'function') d.close();
    else d.removeAttribute('open');
    this.rec.panelOpen.set(false);
  }

  protected async openFile(): Promise<void> {
    const take = await this.rec.pickFile('calibration');
    if (take) await this.rec.calibrate(take);
  }

  protected async useLastTake(): Promise<void> {
    const take = this.rec.lastTake();
    if (take) await this.rec.calibrate(take);
  }

  protected async save(): Promise<void> {
    if (await this.rec.saveCalibration()) this.close();
  }

  protected hz(v: number | null): string {
    return v === null ? '—' : v.toFixed(1).replace('.', ',');
  }

  protected cents(s: MeasuredString): string {
    if (s.cents === null) return '—';
    const c = Math.round(s.cents);
    return `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(c)}`;
  }
}
