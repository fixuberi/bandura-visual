import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterRenderEffect, computed, effect, inject, signal, viewChild } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import type { ScanType } from '../../../core/library';
import { WizardLauncher } from '../../bandura-wizard/wizard-launcher';
import { InstrumentSession } from '../../instrument/instrument-session';
import { formatDate } from '../../library/wording';
import { OpenFlow } from '../open-flow';

/**
 * «Відкрити» (BV-12): the modal <dialog> of OpenFlow (open-flow.ts), placed once in the app shell (O5). It only shows
 * the flow's state: `visible` opens / closes it, `step` picks the view (@switch):
 *   choose     Скан… / Файл… (the hidden file input lives here) / Запис… (needs a calibration, O13) / З бібліотеки… (not on
 *              «Бібліотека», O3) / Демо; disabled while anything runs (`canStart`, O11)
 *   scan-type  «Композиція / Вправа» (O2) → «Вибрати сторінки…»
 *   picking    the OS dialog is up: text only
 *   working    progress, «Скасувати» (cancelJob), «Сховати» (hide, the job goes on, O7)
 *   library    search + rows (library-list.ts), the playing one disabled
 * Esc (O15): the native `cancel` is always prevented and turned into `hide()` — never a cancel of the job. A native
 * close (`close` event) hides too, so `visible` follows the element.
 */
@Component({
  selector: 'app-open-dialog',
  templateUrl: './open-dialog.html',
  styleUrl: './open-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OpenDialog {
  protected readonly flow = inject(OpenFlow);
  private readonly router = inject(Router);
  private readonly launcher = inject(WizardLauncher);
  private readonly instruments = inject(InstrumentSession);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly search = viewChild<ElementRef<HTMLInputElement>>('search');

  private readonly url = signal(this.router.url);
  /** «З бібліотеки…» is not offered on «Бібліотека» itself (O3). */
  protected readonly onLibrary = computed(() => this.url().split(/[?#]/)[0] === '/library');
  protected readonly types: readonly { readonly value: ScanType; readonly label: string }[] = [
    { value: 'composition', label: 'Композиція' },
    { value: 'exercise', label: 'Вправа' },
  ];
  protected readonly formatDate = formatDate;
  protected readonly pickingText = computed(() => (this.runningKind() === 'recording' ? 'Вибір файлу…' : 'Вибір сторінок…'));
  protected readonly progressText = computed(() => {
    const j = this.flow.job();
    return (j?.state === 'running' && j.text) || 'Розпізнаю…';
  });
  private readonly runningKind = computed(() => {
    const j = this.flow.job();
    return j?.state === 'running' ? j.kind : null;
  });

  constructor() {
    const sub = this.router.events.subscribe((e) => {
      if (e instanceof NavigationEnd) this.url.set(e.urlAfterRedirects);
    });
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    effect(() => {
      const d = this.dialog().nativeElement;
      const shown = this.flow.visible();
      if (shown && !d.open) {
        if (typeof d.showModal === 'function') d.showModal();
        else d.setAttribute('open', ''); // jsdom
      } else if (!shown && d.open) {
        if (typeof d.close === 'function') d.close();
        else d.removeAttribute('open');
      }
    });
    // the search field appears inside an already open dialog, where `autofocus` does not act
    afterRenderEffect(() => this.search()?.nativeElement.focus());
  }

  /** Esc (O15): close the dialog ourselves; in 'working' that is «Сховати», the job goes on. */
  protected escape(e: Event): void {
    e.preventDefault();
    this.flow.hide();
  }

  protected pickFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.flow.openFile(file);
  }

  /** O13: «Калібрувати» → the wizard for the active bandura (on «Інструменти»). */
  protected calibrate(): void {
    this.flow.hide();
    this.launcher.open({ kind: 'recalibrate', id: this.instruments.activeId() });
  }
}
