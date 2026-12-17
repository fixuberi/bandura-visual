import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { BanduraState } from '../../../../core/library';
import { DEVIATION_LIMIT_CENTS, centsLabel, deviationCents, hzLabel, midiLabel } from '../wording';

interface Row {
  readonly order: number;
  readonly name: string;
  readonly sounds: string;
  readonly preset: string;
  readonly measured: string;
  readonly deviation: string;
  /** |deviation| > DEVIATION_LIMIT_CENTS (I7). */
  readonly bad: boolean;
}

/**
 * «Струни» of one bandura (I6): № · «Нота» (the string's name) · «Звучить» (written MIDI + transposition) · «Пресет, Гц»
 * (referenceHz) · «Виміряно, Гц» (its current calibration's string with the same order, «—» without) · «Відхилення,
 * цент» (red beyond ±DEVIATION_LIMIT_CENTS, I7).
 */
@Component({
  selector: 'app-strings-table',
  templateUrl: './strings-table.html',
  styleUrl: './strings-table.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StringsTable {
  readonly bandura = input.required<BanduraState>();

  protected readonly rows = computed<readonly Row[]>(() => {
    const { def, current } = this.bandura();
    const measured = current?.calibration.strings ?? [];
    return def.strings.map((s) => {
      const hz = measured.find((m) => m.order === s.order || m.stringId === `s${s.order}`)?.hz ?? null;
      const cents = hz === null ? null : deviationCents(hz, s.referenceHz);
      return {
        order: s.order,
        name: s.name,
        sounds: midiLabel(s.writtenMidi + def.transposition),
        preset: hzLabel(s.referenceHz),
        measured: hzLabel(hz),
        deviation: cents === null ? '—' : centsLabel(cents),
        bad: cents !== null && Math.abs(cents) > DEVIATION_LIMIT_CENTS,
      };
    });
  });
}
