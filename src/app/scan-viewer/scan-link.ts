import { Injectable, computed, inject, signal } from '@angular/core';
import { EditSession } from '../editing/edit-session';
import { PlayerSession } from '../session/player-session';
import { ScanIndex } from './model/scan-index';

/**
 * Piano-roll ↔ scan (M3b): the state both sides share, and the two directions of the link.
 *   reveal(id)  roll → scan: a clicked / selected note; the panel scrolls to its box and marks it (`focus`)
 *   pick(id)    scan → roll: a clicked box; a bandura note becomes the EditSession selection, the player seeks to it
 * `index` (model/scan-index.ts) answers box / hit / seconds / sounding questions for the loaded piece.
 */
@Injectable({ providedIn: 'root' })
export class ScanLink {
  private readonly session = inject(PlayerSession);
  private readonly edit = inject(EditSession);
  private seq = 0;

  /** The «Скан» panel is shown. */
  readonly open = signal(false);
  /** During playback the sounding notes' boxes light up and the panel follows them. */
  readonly followPlayback = signal(true);
  readonly index = computed(() => {
    const piece = this.session.piece();
    return new ScanIndex(piece?.score ?? null, piece?.timeline ?? null);
  });
  /** The note to show; `seq` changes on every reveal so the same note scrolls into view again. */
  readonly focus = signal<{ id: string; seq: number } | null>(null);

  reveal(id: string | null | undefined): void {
    if (id && this.index().box(id)) this.focus.set({ id, seq: ++this.seq });
  }

  pick(id: string): void {
    const box = this.index().box(id);
    if (!box) return;
    if (box.editable) this.edit.select([id]);
    const t = this.index().secondsOf(id);
    if (t !== null) this.session.seek(t);
    this.focus.set({ id, seq: ++this.seq });
  }
}
