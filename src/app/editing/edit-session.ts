import { Injectable, computed, inject, signal } from '@angular/core';
import { Fraction, type Hand, type Score } from '../../core/score';
import { applyEdit, type AlignReference, type ScoreEdit } from '../../core/score/edit';
import { LibrarySession } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { DEFAULT_GRID, type GridOption } from './grid';
import { EditHistory } from './history';
import type { KeyAction } from './keyboard';

export type SelectMode = 'replace' | 'add' | 'toggle';

const NONE: ReadonlySet<string> = new Set();

/**
 * How the user fixes the loaded piece (M3a, D16). Every change is a core `ScoreEdit` (core/score/edit) applied here:
 *
 *   apply(edit) → applyEdit(score) → same Score? nothing happened
 *               → history.push(old) → PlayerSession.replaceScore(new): Timeline rebuilt, Transport reloaded with
 *                 position / loop / tempo kept → LibrarySession.edited(new, first): 'before-edit' version on the first
 *                 edit since opening, debounced save (library entries only; the demo is edited in memory)
 *   undo / redo  → the same commit with a Score from history.ts (whole immutable states)
 *
 * State (history, selection) belongs to one Score lineage: when PlayerSession shows a Score this session did not
 * produce (another piece opened, a version restored) it starts over — no undo into another piece.
 * Who calls it: the piano-roll (pointer gestures → piano-roll/edit/, keys → keyboard.ts) and the «поза строєм»
 * panel (manual string). «Редагувати» (`editing`) only changes what pointer and plain keys do; undo works always.
 * Only bandura notes are offered for editing; the voice part is not editable in M3a.
 * Rhythm repairs (M3b, core/score/edit/repair): «Зсунути далі» (`shiftRest`, ± one grid step from the selection on)
 * and «Вирівняти з іншим станом» (`align` by notehead x on the scan; the selection's systems or all; reference staff
 * `alignReference`). The scan panel (app/scan-viewer) selects notes here too.
 */
@Injectable({ providedIn: 'root' })
export class EditSession {
  private readonly session = inject(PlayerSession);
  private readonly library = inject(LibrarySession);
  private readonly history = new EditHistory<Score>();

  readonly editing = signal(false);
  readonly grid = signal<GridOption>(DEFAULT_GRID);
  /** Which staff keeps its rhythm in «Вирівняти з іншим станом». */
  readonly alignReference = signal<AlignReference>('auto');

  /** The Score history and selection belong to. */
  private readonly own = signal<Score | null>(null);
  private readonly picked = signal<ReadonlySet<string>>(NONE);
  /** Bumped on every history change (history itself is not a signal). */
  private readonly rev = signal(0);
  private editedSinceOpen = false;

  private readonly current = computed(() => {
    const score = this.session.piece()?.score ?? null;
    return score !== null && score === this.own();
  });
  readonly selection = computed(() => (this.current() ? this.picked() : NONE));
  readonly canUndo = computed(() => (this.rev(), this.current() && this.history.canUndo));
  readonly canRedo = computed(() => (this.rev(), this.current() && this.history.canRedo));

  setEditing(on: boolean): void {
    this.editing.set(on && !!this.session.piece());
    if (!on) this.picked.set(NONE);
  }

  /** The Score being edited (the loaded one), after syncing state to it. */
  score(): Score | null {
    const score = this.session.piece()?.score ?? null;
    if (score && score !== this.own()) this.startOver(score);
    return score;
  }

  /** Applies one edit; false if it changed nothing (or nothing is loaded). */
  apply(edit: ScoreEdit): boolean {
    const score = this.score();
    if (!score) return false;
    const next = applyEdit(score, edit, this.session.instrument);
    if (next === score) return false;
    this.history.push(score);
    this.commit(next);
    return true;
  }

  undo(): boolean {
    const score = this.score();
    const prev = score && this.history.undo(score);
    if (!prev) return false;
    this.commit(prev);
    return true;
  }

  redo(): boolean {
    const score = this.score();
    const next = score && this.history.redo(score);
    if (!next) return false;
    this.commit(next);
    return true;
  }

  select(ids: readonly string[], mode: SelectMode = 'replace'): void {
    if (!this.score()) return;
    const set = new Set(mode === 'replace' ? [] : this.picked());
    for (const id of ids) {
      if (mode === 'toggle' && set.has(id)) set.delete(id);
      else set.add(id);
    }
    this.picked.set(set);
  }

  clearSelection(): void {
    this.picked.set(NONE);
  }

  deleteSelection(): boolean {
    const ids = [...this.selection()];
    return ids.length > 0 && this.apply({ kind: 'delete', ids });
  }

  setHand(hand: Hand | null): boolean {
    const ids = [...this.selection()];
    return ids.length > 0 && this.apply({ kind: 'hand', ids, hand });
  }

  /** Graces ↔ notes; a grace turned back into a note gets one grid step. */
  toggleGrace(): boolean {
    const ids = [...this.selection()];
    return ids.length > 0 && this.apply({ kind: 'grace', ids, duration: this.grid().step });
  }

  /** «Зсунути далі»: the selection's staves from their earliest selected note on, one grid step later (+1) / earlier (−1). */
  shiftRest(direction: 1 | -1): boolean {
    const ids = [...this.selection()];
    const by = Fraction.mul(this.grid().step, Fraction.of(direction));
    return ids.length > 0 && this.apply({ kind: 'shift-rest', ids, by });
  }

  /** «Вирівняти з іншим станом»: the systems of the selection, or every system (`all`). */
  align(all = false): boolean {
    const ids = all ? 'all' : [...this.selection()];
    return (all || ids.length > 0) && this.apply({ kind: 'align', ids, reference: this.alignReference() });
  }

  /** Manual string for a note without one (null = back to «поза строєм»). */
  setString(noteId: string, stringId: string | null): boolean {
    return this.apply({ kind: 'string', ids: [noteId], stringId });
  }

  /** A key from keyboard.ts; true if it did something (the caller then prevents the default). */
  key(action: KeyAction): boolean {
    switch (action) {
      case 'undo':
        return this.undo();
      case 'redo':
        return this.redo();
      case 'delete':
        return this.deleteSelection();
      case 'hand-left':
        return this.setHand('L');
      case 'hand-right':
        return this.setHand('R');
      case 'hand-none':
        return this.setHand(null);
      case 'grace':
        return this.toggleGrace();
      case 'shift-earlier':
        return this.shiftRest(-1);
      case 'shift-later':
        return this.shiftRest(1);
      case 'align':
        return this.align();
      case 'clear-selection': {
        const had = this.selection().size > 0;
        this.clearSelection();
        return had;
      }
    }
  }

  private commit(score: Score): void {
    const first = !this.editedSinceOpen;
    this.editedSinceOpen = true;
    this.own.set(score);
    this.session.replaceScore(score);
    this.library.edited(score, first);
    const ids = new Set(score.notes.map((n) => n.id));
    const kept = [...this.picked()].filter((id) => ids.has(id));
    if (kept.length !== this.picked().size) this.picked.set(new Set(kept));
    this.rev.update((r) => r + 1);
  }

  private startOver(score: Score): void {
    this.history.clear();
    this.editedSinceOpen = false;
    this.picked.set(NONE);
    this.own.set(score);
    this.rev.update((r) => r + 1);
  }
}

