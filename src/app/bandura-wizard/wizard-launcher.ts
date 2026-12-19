import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { InstrumentSession } from '../instrument/instrument-session';
import type { WizardStart } from './bandura-wizard';

/**
 * Opens the bandura wizard from anywhere (root; the dialog itself is lazy and lives on «Інструменти»):
 *
 *   open(start)   «+ Додати бандуру» ({kind: 'new'}), «(Пере)калібрувати» ({kind: 'recalibrate', id}), the recorder's
 *                 take (chunk 5); goes to «Інструменти», whose page shows <app-bandura-wizard-dialog> while `start` is set.
 *   W5            no banduras in the library (`InstrumentSession.empty`) → open({kind: 'empty'}) by itself. The shell
 *                 injects this service so the watch runs from the start.
 *   close()       the dialog went away (closed, saved or destroyed with the page).
 *   mayLeave()    route guard of «Інструменти»: asks the open dialog first (W15; never leaves in the empty mode).
 */
@Injectable({ providedIn: 'root' })
export class WizardLauncher {
  private readonly router = inject(Router);
  private readonly instruments = inject(InstrumentSession);
  private readonly state = signal<WizardStart | null>(null);
  private leaveCheck: (() => Promise<boolean>) | null = null;

  /** How the open wizard was started; null = closed. */
  readonly start = this.state.asReadonly();

  constructor() {
    effect(() => {
      if (this.instruments.empty() && untracked(this.state)?.kind !== 'empty') this.open({ kind: 'empty' });
    });
  }

  open(start: WizardStart): void {
    this.state.set(start);
    void this.router.navigate(['/instruments']);
  }

  close(): void {
    this.state.set(null);
    this.leaveCheck = null;
  }

  /** The open dialog's W15 question, asked before «Інструменти» is left; `close()` drops it. */
  guardLeave(check: () => Promise<boolean>): void {
    this.leaveCheck = check;
  }

  mayLeave(): Promise<boolean> | boolean {
    return this.leaveCheck ? this.leaveCheck() : true;
  }
}
