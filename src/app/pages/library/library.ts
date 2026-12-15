import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { LibrarySession } from '../../library/library-session';
import type { ShelfFilter } from '../../library/shelf/filter';
import { Shelf } from '../../library/shelf/shelf';
import { Trash } from '../../library/trash/trash';
import { PlayerSession } from '../../session/player-session';

/**
 * «Бібліотека» (BV-21): header (filter «усі / композиції / вправи», «Кошик (N)» toggle), «Зараз відкрито» (B3),
 * then the shelf in three columns (library/shelf) or the trash (library/trash). Reads the library on every visit.
 */
@Component({
  selector: 'app-library-page',
  imports: [Shelf, Trash],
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

  constructor() {
    void this.lib.refresh();
  }

  protected toComposition(): void {
    void this.router.navigate(['/composition']);
  }
}
