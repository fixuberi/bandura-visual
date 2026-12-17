import { ChangeDetectionStrategy, Component, computed, inject, input, output } from '@angular/core';
import type { CompositionInfo, ScanEntry } from '../../../core/library';
import { LibrarySession } from '../library-session';
import { CompositionRow } from './composition-row/composition-row';
import { filterShelf, type ShelfFilter } from './filter';
import { ScanCard } from './scan-card/scan-card';

/**
 * The active library in three columns (W1): «Скани (N)» (scan cards with their compositions), «Файли (N)»,
 * «Записи (N)» (composition rows). The filter (filter.ts, W6) picks scans by type and may hide the other two columns;
 * N counts what is shown. Every action goes through LibrarySession; dialogs (versions, scan pages) are the page's —
 * their buttons only emit here.
 *
 *   shelf.ts            columns + empty state (this file)
 *   filter.ts           W6 rules
 *   scan-card/          a scan: title, type tag, «⋯», its compositions
 *   composition-row/    a composition: «Відкрити», «Версії (N)», «⋯»; a line under a scan or a card in a column
 *   inline rename: ui/rename-field/ (shared with the «Інструменти» tabs)
 */
@Component({
  selector: 'app-shelf',
  imports: [CompositionRow, ScanCard],
  templateUrl: './shelf.html',
  styleUrl: './shelf.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Shelf {
  readonly filter = input<ShelfFilter>('all');
  readonly viewScan = output<ScanEntry>();
  readonly versions = output<CompositionInfo>();

  private readonly lib = inject(LibrarySession);

  protected readonly empty = computed(() => {
    const s = this.lib.shelf();
    return !s.scans.length && !s.files.length && !s.recordings.length;
  });
  protected readonly view = computed(() => filterShelf(this.lib.shelf(), this.filter()));
}
