import { ChangeDetectionStrategy, Component, DestroyRef, TemplateRef, afterNextRender, inject, viewChild } from '@angular/core';
import { BanduraView } from '../../bandura/bandura-view';
import { VIEW_BOX } from '../../bandura/drawing/string-decor';
import { ChordSheet } from '../../chord-sheet/chord-sheet';
import { EditSession } from '../../editing/edit-session';
import { MissingNotes } from '../../missing-notes/missing-notes';
import { PianoRoll } from '../../piano-roll/piano-roll';
import { ScanLink } from '../../scan-viewer/scan-link';
import { ScanViewer } from '../../scan-viewer/scan-viewer';
import { PlayerSession } from '../../session/player-session';
import { shortcutKey } from '../../ui/keys';
import { RailSlot } from '../../ui/rail-slot';
import { CompositionView } from './composition-view';
import { EditBar } from './edit-bar/edit-bar';
import { PieceHeader } from './piece-header/piece-header';
import { CompositionRail } from './rail/rail';
import { SoundBar } from './sound-bar/sound-bar';

/**
 * «Композиція»: the player screen (BV-13, wireframe composition-b). How it is put together:
 *
 *   rail/          the page's tools in the shell rail — open, play, time, seek, loop, view, ✎, record. The page keeps them in
 *                  `<ng-template #railTools>` and hands it to RailSlot after the first render; cleared on destroy.
 *   stage          the bandura at full height + the side column: piece-header/ (title, source, status: progress and
 *                  errors, K1), chords, missing notes, legend.
 *   edit-bar/      the roll's edit controls, only while editing (K13).
 *   sound-bar/     «Звук»: tempo, metronome, voice, latency.
 *   piano-roll     full width, with its hint line; the «Скан» panel (scan-viewer) on the right, over all rows, when open.
 *   composition-view.ts   view options shared by the rail and the stage (string names, K12).
 *
 * Space = play / pause (K5) while the page is shown, also while editing; not while typing, with a modifier or a dialog open.
 */
@Component({
  selector: 'app-composition-page',
  imports: [BanduraView, ChordSheet, CompositionRail, EditBar, MissingNotes, PianoRoll, PieceHeader, ScanViewer, SoundBar],
  templateUrl: './composition.html',
  styleUrl: './composition.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'keydown($event)', '(document:keyup)': 'keyup($event)' },
})
export class CompositionPage {
  protected readonly view = inject(CompositionView);
  protected readonly scan = inject(ScanLink);
  protected readonly edit = inject(EditSession);
  private readonly session = inject(PlayerSession);
  protected readonly banduraRatio = `${VIEW_BOX.width} / ${VIEW_BOX.height}`;

  private readonly railTools = viewChild.required<TemplateRef<unknown>>('railTools');
  /** Space went down on this page: its keyup is swallowed too, so a focused button or checkbox does not also act. */
  private spaceHeld = false;

  constructor() {
    const rail = inject(RailSlot);
    let registered: TemplateRef<unknown> | null = null;
    // After the first render, not during it: the shell's template reads the slot (no change after check).
    afterNextRender(() => rail.set((registered = this.railTools())));
    inject(DestroyRef).onDestroy(() => registered && rail.clear(registered));
  }

  protected keydown(e: KeyboardEvent): void {
    if (!isSpace(e) || !shortcutKey(e)) return;
    e.preventDefault();
    this.spaceHeld = true;
    if (!e.repeat && this.session.piece()) this.session.togglePlay();
  }

  protected keyup(e: KeyboardEvent): void {
    if (!isSpace(e) || !this.spaceHeld) return;
    this.spaceHeld = false;
    e.preventDefault();
  }
}

function isSpace(e: KeyboardEvent): boolean {
  return (e.key === ' ' || e.code === 'Space') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
}
