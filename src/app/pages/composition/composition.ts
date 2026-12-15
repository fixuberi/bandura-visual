import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { BanduraView } from '../../bandura/bandura-view';
import { ChordSheet } from '../../chord-sheet/chord-sheet';
import { MissingNotes } from '../../missing-notes/missing-notes';
import { PianoRoll } from '../../piano-roll/piano-roll';
import { PlayerControls } from '../../player-controls/player-controls';
import { ScanLink } from '../../scan-viewer/scan-link';
import { ScanViewer } from '../../scan-viewer/scan-viewer';

/** «Композиція»: the player screen — toolbar, bandura, chords, missing notes, piano-roll, scan panel. */
@Component({
  selector: 'app-composition-page',
  imports: [PlayerControls, BanduraView, ChordSheet, PianoRoll, MissingNotes, ScanViewer],
  templateUrl: './composition.html',
  styleUrl: './composition.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CompositionPage {
  protected readonly showLabels = signal(true);
  protected readonly scan = inject(ScanLink);
}
