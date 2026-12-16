import { Injectable, signal } from '@angular/core';

/**
 * How «Композиція» is shown (K12), shared by the rail's «Вигляд» flyout and the stage. A root service, so the choice
 * survives leaving the page. The «Скан» panel toggle is `ScanLink.open` (scan-viewer), not here.
 */
@Injectable({ providedIn: 'root' })
export class CompositionView {
  /** String names on the bandura drawing. */
  readonly showLabels = signal(true);
}
