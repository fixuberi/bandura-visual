import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { OpenFlow, type OpenJob } from '../open-flow';

/**
 * The state of OpenFlow's recognition job as one line (O7), shared by <app-open-button variant="primary"> and the
 * «Композиція» piece header:
 *   running  «Розпізнаю 2/3…» — click reopens the dialog on 'working' (off with `running: false`, where a progress line exists)
 *   done     «Готово: «title» —» «Відкрити» (openDone) «×»
 *   failed   «Не вдалося: …» «×»
 * plus the known-pages notice (O12). «×» = dismissJob, which clears both.
 */
@Component({
  selector: 'app-open-job-chip',
  templateUrl: './job-chip.html',
  styleUrl: './job-chip.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[hidden]': '!visible()' },
})
export class OpenJobChip {
  protected readonly flow = inject(OpenFlow);
  /** Show the running job too (the library header). */
  readonly running = input(true);

  protected readonly runningJob = computed(() => only(this.flow.job(), 'running'));
  protected readonly doneJob = computed(() => only(this.flow.job(), 'done'));
  protected readonly failedJob = computed(() => only(this.flow.job(), 'failed'));
  protected readonly visible = computed(() => !!(this.flow.notice() || this.doneJob() || this.failedJob() || (this.runningJob() && this.running())));
}

function only<S extends NonNullable<OpenJob>['state']>(job: OpenJob, state: S): Extract<OpenJob, { state: S }> | null {
  return job?.state === state ? (job as Extract<OpenJob, { state: S }>) : null;
}
