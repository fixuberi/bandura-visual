import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { CompositionInfo, ScanEntry } from '../../../core/library';
import { ScanPagesDialog } from '../../library/dialogs/scan-pages/scan-pages-dialog';
import { VersionsDialog } from '../../library/dialogs/versions/versions-dialog';
import { OpenActions } from '../../library/open-actions';
import { Menu } from '../../ui/menu/menu';
import { LibrarySession } from '../../library/library-session';
import type { ShelfFilter } from '../../library/shelf/filter';
import { Shelf } from '../../library/shelf/shelf';
import { Trash } from '../../library/trash/trash';
import { PlayerSession } from '../../session/player-session';

/**
 * «Бібліотека» (BV-21): header («Відкрити ▾» → library/open-actions.ts, filter «усі / композиції / вправи», «Кошик (N)» toggle), «Зараз відкрито» (B3),
 * then the shelf in three columns (library/shelf) or the trash (library/trash). Reads the library on every visit.
 */
@Component({
  selector: 'app-library-page',
  imports: [Menu, ScanPagesDialog, Shelf, Trash, VersionsDialog],
  templateUrl: './library.html',
  styleUrl: './library.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryPage {
  protected readonly lib = inject(LibrarySession);
  protected readonly session = inject(PlayerSession);
  private readonly router = inject(Router);

  protected readonly filters: readonly { readonly value: ShelfFilter; readonly label: string }[] = [
    { value: 'all', label: 'усі' },
    { value: 'composition', label: 'композиції' },
    { value: 'exercise', label: 'вправи' },
  ];
  protected readonly filter = signal<ShelfFilter>('all');
  protected readonly showTrash = signal(false);
  protected readonly open = inject(OpenActions);
  /** The dialogs: created while a composition / scan is chosen, dropped on close. */
  protected readonly versionsFor = signal<CompositionInfo | null>(null);
  protected readonly scanOpen = signal<ScanEntry | null>(null);

  constructor() {
    void this.lib.refresh();
  }

  protected openFile(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (file) void this.open.file(file);
  }

  protected toComposition(): void {
    void this.router.navigate(['/composition']);
  }
}
