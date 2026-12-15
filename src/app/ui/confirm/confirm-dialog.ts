import { ChangeDetectionStrategy, Component, ElementRef, effect, inject, viewChild } from '@angular/core';
import { Confirm } from './confirm';

/**
 * The modal <dialog> of Confirm (confirm.ts): opens while a question waits, closes when it is answered.
 * Esc closes the dialog natively; its `close` event answers false. Placed once, in the app shell.
 */
@Component({
  selector: 'app-confirm-dialog',
  templateUrl: './confirm-dialog.html',
  styleUrl: './confirm-dialog.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConfirmDialog {
  protected readonly confirm = inject(Confirm);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const d = this.dialog().nativeElement;
      const asking = !!this.confirm.request();
      if (asking && !d.open) {
        if (typeof d.showModal === 'function') d.showModal();
        else d.setAttribute('open', ''); // jsdom
      } else if (!asking && d.open) {
        if (typeof d.close === 'function') d.close();
        else d.removeAttribute('open');
      }
    });
  }
}
