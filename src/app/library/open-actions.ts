import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { ScanImport } from '../scan/scan-import';
import { PlayerSession } from '../session/player-session';
import { RecordingRecognizer } from '../transcription/recording-recognizer';
import { LibrarySession } from './library-session';

/**
 * «Відкрити ▾» of the library page (B1): the same open actions as the «Композиція» toolbar (they call the same
 * services), and each one goes to «Композиція» when the piece is on its way, so loading / recognition progress shows
 * there. File and demo: after the piece is loaded; scan and recording: as soon as a file is picked (a cancelled
 * dialog stays on the page). A failed open stays on the page, where the error shows.
 */
@Injectable({ providedIn: 'root' })
export class OpenActions {
  private readonly lib = inject(LibrarySession);
  private readonly session = inject(PlayerSession);
  private readonly scanImport = inject(ScanImport);
  private readonly recognizer = inject(RecordingRecognizer);
  private readonly router = inject(Router);

  /** Scan and recording need the Electron bridge. */
  readonly desktop = this.scanImport.available;

  async file(file: File): Promise<void> {
    this.session.error.set(null);
    await this.lib.openFile(file);
    if (!this.session.error()) await this.toComposition();
  }

  async demo(): Promise<void> {
    this.session.error.set(null);
    await this.session.openDemo();
    if (!this.session.error()) await this.toComposition();
  }

  scan(): Promise<void> {
    return this.scanImport.open(() => void this.toComposition());
  }

  recording(): Promise<void> {
    return this.recognizer.openAndTranscribe(() => void this.toComposition());
  }

  private toComposition(): Promise<boolean> {
    return this.router.navigate(['/composition']);
  }
}
