import { Injectable, signal } from '@angular/core';

/** Strings to show on the bandura outside playback (e.g. a chord under the pointer in the chord sheet). Ids = StringDef.id. */
@Injectable({ providedIn: 'root' })
export class StringPreview {
  readonly strings = signal<ReadonlySet<string>>(new Set());

  show(ids: Iterable<string>): void {
    this.strings.set(new Set(ids));
  }

  clear(): void {
    if (this.strings().size) this.strings.set(new Set());
  }
}
