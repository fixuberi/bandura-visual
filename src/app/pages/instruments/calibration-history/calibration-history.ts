import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { BanduraState } from '../../../../core/library';
import { InstrumentSession } from '../../../instrument/instrument-session';
import { formatDate } from '../../../library/wording';
import { hzLabel } from '../wording';

/**
 * «Історія калібрувань» of one bandura (I9), newest first: date, source file, strings count, tag «поточне» on the current
 * one, else «Зробити поточним» (pins it, I10 → InstrumentSession.setCurrentCalibration); «Ноти й Гц ▾» opens a row
 * with `№ name Hz` per measured string. A calibration that no longer fits the bandura's notes (W12, `fits` = false) gets the
 * tag «інший стрій» instead of the button.
 */
@Component({
  selector: 'app-calibration-history',
  templateUrl: './calibration-history.html',
  styleUrl: './calibration-history.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CalibrationHistory {
  readonly bandura = input.required<BanduraState>();

  private readonly instruments = inject(InstrumentSession);
  /** Ids of the calibrations whose detail row is open. */
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly formatDate = formatDate;
  protected readonly hz = hzLabel;

  protected readonly rows = computed(() => {
    const { def, current, history } = this.bandura();
    const names = new Map(def.strings.map((s) => [s.order, s.name]));
    return history.map((c) => ({
      info: c,
      current: c.id === current?.id,
      fits: c.fits,
      strings: c.calibration.strings.map((s) => ({ order: s.order, name: names.get(s.order) ?? '', hz: s.hz })),
    }));
  });

  protected toggle(id: string): void {
    this.expanded.update((open) => {
      const next = new Set(open);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected makeCurrent(calibrationId: string): void {
    void this.instruments.setCurrentCalibration(this.bandura().def.id, calibrationId);
  }
}
