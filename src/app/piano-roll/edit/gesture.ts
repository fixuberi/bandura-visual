import type { Box } from '../view/layout';
import type { NoteHit } from './hit-test';

/** Pointer in the rows: canvas px, composition seconds, row index. */
export interface RollPointer {
  x: number;
  y: number;
  t: number;
  row: number;
}

/** What a gesture asks for. Times and rows are raw (unsnapped); piano-roll/edit/plan.ts snaps them. */
export type GestureOutcome =
  | { kind: 'none' }
  | { kind: 'select'; ids: string[]; mode: 'replace' | 'toggle' | 'add' }
  | { kind: 'marquee'; box: Box; additive: boolean }
  | { kind: 'move'; anchorId: string; dt: number; dRows: number }
  | { kind: 'resize'; id: string; t: number };

/** The drag in progress, for the preview. */
export type GestureDrag =
  | { kind: 'marquee'; box: Box }
  | { kind: 'move'; anchorId: string; dt: number; dRows: number }
  | { kind: 'resize'; id: string; t: number };

/** Pointer travel (px) before a press becomes a drag. */
export const DRAG_THRESHOLD = 4;

type State =
  | { kind: 'idle' }
  | { kind: 'move'; from: RollPointer; anchorId: string; wasSelected: boolean; moved: boolean }
  | { kind: 'resize'; from: RollPointer; id: string; moved: boolean }
  | { kind: 'marquee'; from: RollPointer; additive: boolean; moved: boolean; to: RollPointer };

const NONE: GestureOutcome = { kind: 'none' };

/**
 * Pointer gestures of «Редагувати» on the rows, as a plain state machine (no DOM):
 *   press on a note            → it becomes the selection (unless already in it); drag = move the selection;
 *                                a click inside a multi-selection narrows it to that note
 *   Ctrl / Shift + press note  → toggle it in the selection (no drag)
 *   press on a note's right end → drag = duration (the note is selected first)
 *   press on empty space        → drag = marquee (Ctrl / Shift: add to the selection); a click clears the selection
 * down() may already return a selection change; up() returns the finished gesture.
 */
export class RollGesture {
  private state: State = { kind: 'idle' };

  get active(): boolean {
    return this.state.kind !== 'idle';
  }

  down(p: RollPointer, hit: NoteHit | null, additive: boolean, selection: ReadonlySet<string>): GestureOutcome {
    if (hit && additive) {
      this.state = { kind: 'idle' };
      return { kind: 'select', ids: [hit.id], mode: 'toggle' };
    }
    if (hit?.edge) {
      this.state = { kind: 'resize', from: p, id: hit.id, moved: false };
      return selection.has(hit.id) ? NONE : { kind: 'select', ids: [hit.id], mode: 'replace' };
    }
    if (hit) {
      const wasSelected = selection.has(hit.id);
      this.state = { kind: 'move', from: p, anchorId: hit.id, wasSelected, moved: false };
      return wasSelected ? NONE : { kind: 'select', ids: [hit.id], mode: 'replace' };
    }
    this.state = { kind: 'marquee', from: p, to: p, additive, moved: false };
    return NONE;
  }

  /** The drag to preview, or null while it is still a click. */
  move(p: RollPointer): GestureDrag | null {
    const s = this.state;
    if (s.kind === 'idle') return null;
    if (!s.moved && Math.hypot(p.x - s.from.x, p.y - s.from.y) < DRAG_THRESHOLD) return null;
    s.moved = true;
    switch (s.kind) {
      case 'move':
        return { kind: 'move', anchorId: s.anchorId, dt: p.t - s.from.t, dRows: p.row - s.from.row };
      case 'resize':
        return { kind: 'resize', id: s.id, t: p.t };
      case 'marquee':
        s.to = p;
        return { kind: 'marquee', box: box(s.from, p) };
    }
  }

  up(p: RollPointer): GestureOutcome {
    const drag = this.move(p);
    const s = this.state;
    this.state = { kind: 'idle' };
    switch (s.kind) {
      case 'idle':
        return NONE;
      case 'move':
        if (drag?.kind === 'move') return drag;
        return s.wasSelected ? { kind: 'select', ids: [s.anchorId], mode: 'replace' } : NONE;
      case 'resize':
        return drag?.kind === 'resize' ? drag : NONE;
      case 'marquee':
        if (drag?.kind === 'marquee') return { kind: 'marquee', box: drag.box, additive: s.additive };
        return s.additive ? NONE : { kind: 'select', ids: [], mode: 'replace' };
    }
  }

  cancel(): void {
    this.state = { kind: 'idle' };
  }
}

function box(a: RollPointer, b: RollPointer): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}
