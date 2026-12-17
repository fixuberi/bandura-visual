import { Injectable, effect, inject } from '@angular/core';
import { Router } from '@angular/router';
import { OpenFlow } from '../open/open-flow';

/**
 * Interim (BV-12 chunk 1, removed in chunk 2): the library's «Відкрити ▾» and the «Композиція» rail flyout, as a thin
 * adapter over OpenFlow (app/open). Each call runs as if the dialog were shown (O4: the result is loaded, then
 * «Композиція»). Scan and recording also go to «Композиція» as soon as pages / a file were picked, because their
 * progress and «Скасувати» show there (piece header); a cancelled OS dialog stays on the page.
 */
@Injectable({ providedIn: 'root' })
export class OpenActions {
  private readonly flow = inject(OpenFlow);
  private readonly router = inject(Router);
  private followPick = false;

  /** Scan and recording need the Electron bridge. */
  readonly desktop = this.flow.desktop;

  constructor() {
    effect(() => {
      if (this.flow.step() !== 'working' || !this.followPick) return;
      this.followPick = false;
      void this.router.navigate(['/composition']);
    });
  }

  file(file: File): Promise<void> {
    return this.flow.openFile(file);
  }

  demo(): Promise<void> {
    return this.flow.openDemo();
  }

  scan(): Promise<void> {
    return this.job(() => this.flow.startScan());
  }

  recording(): Promise<void> {
    return this.job(() => this.flow.startRecording());
  }

  private async job(start: () => Promise<void>): Promise<void> {
    this.flow.show();
    this.followPick = true;
    try {
      await start();
    } finally {
      this.followPick = false;
    }
  }
}
