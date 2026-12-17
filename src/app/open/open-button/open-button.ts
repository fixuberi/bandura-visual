import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Icon } from '../../ui/icons';
import { OpenJobChip } from '../job-chip/job-chip';
import { OpenFlow } from '../open-flow';

/**
 * «Відкрити» (BV-12): opens the dialog (OpenFlow.show) and shows the recognition job (O7).
 *   primary  «Бібліотека» header: the primary button + the job chip next to it (job-chip/)
 *   icon     «Композиція» rail: the rail tool with a dot while a job runs or has ended (red when it failed); the chip
 *            text is in the piece header, to keep the rail narrow
 */
@Component({
  selector: 'app-open-button',
  imports: [Icon, OpenJobChip],
  templateUrl: './open-button.html',
  styleUrl: './open-button.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OpenButton {
  readonly variant = input<'primary' | 'icon'>('primary');

  protected readonly flow = inject(OpenFlow);
  protected readonly title = computed(() => {
    const j = this.flow.job();
    if (!j) return 'Відкрити';
    if (j.state === 'running') return `Відкрити — ${j.text || 'Розпізнаю…'}`;
    return j.state === 'done' ? `Відкрити — Готово: «${j.title}»` : `Відкрити — Не вдалося: ${j.message}`;
  });
}
