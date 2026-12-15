import { ChangeDetectionStrategy, Component } from '@angular/core';
import { LibraryPanel } from '../../library/panel/library-panel';

/** «Бібліотека»: heading + the library list (opening a piece leads to «Композиція»). */
@Component({
  selector: 'app-library-page',
  imports: [LibraryPanel],
  templateUrl: './library.html',
  styleUrl: './library.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LibraryPage {}
