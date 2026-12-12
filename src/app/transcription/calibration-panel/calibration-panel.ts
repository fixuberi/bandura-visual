import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import type { MeasuredString } from '../../../core/recognition/recording';
import { formatDate } from '../../library/panel/wording';
import { RecordingRecognizer } from '../recording-recognizer';

/**
 * Toolbar button «Калібрування» + its modal <dialog> (F15): measure strings 1 → 21 from the last take of «Запис» or
 * from a WAV, show per string the measured Hz and cents vs the preset (rows out of range / out of order marked),
 * «Зберегти» makes it the active calibration. Opens itself when RecordingRecognizer.panelOpen turns true
 * (the recorder row's «Калібрувати за цим записом»). All work is in RecordingRecognizer.
 */
@Component({
  selector: 'app-calibration-panel',
  templateUrl: './calibration-panel.html',
  styleUrl: './calibration-panel.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalibrationPanel {
  protected readonly rec = inject(RecordingRecognizer);
  protected readonly date = formatDate;
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      if (!this.rec.panelOpen()) return;
      const d = this.dialog().nativeElement;
      if (d.open) return;
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    });
  }

  protected show(): void {
    this.rec.openPanel();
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
    await this.rec.saveCalibration();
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
