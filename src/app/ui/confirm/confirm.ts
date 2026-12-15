import { Injectable, computed, signal } from '@angular/core';

/** One question of the confirm dialog. */
export interface ConfirmRequest {
  /** «Перенести скан у кошик?» */
  readonly title: string;
  /** A line under the title, e.g. what else goes along. */
  readonly detail?: string;
  /** Label of the button that says yes: «У кошик», «Видалити назавжди». */
  readonly ok: string;
  /** The OK button in the error colour (destructive actions, W10). */
  readonly danger?: boolean;
}

/**
 * Asking before an action (W10): `if (await inject(Confirm).ask({...})) doIt();`.
 * One question at a time; ConfirmDialog (confirm-dialog.ts, placed once in the app shell) shows it as a modal
 * <dialog> and answers: OK → true; «Скасувати», Esc or closing the dialog → false. A new question while one is open
 * answers the old one with false.
 */
@Injectable({ providedIn: 'root' })
export class Confirm {
  private readonly open = signal<{ readonly request: ConfirmRequest; readonly resolve: (ok: boolean) => void } | null>(null);

  /** The question waiting for an answer, or null. */
  readonly request = computed(() => this.open()?.request ?? null);

  ask(request: ConfirmRequest): Promise<boolean> {
    this.answer(false);
    return new Promise((resolve) => this.open.set({ request, resolve }));
  }

  /** No-op when nothing is asked. */
  answer(ok: boolean): void {
    const pending = this.open();
    if (!pending) return;
    this.open.set(null);
    pending.resolve(ok);
  }
}
