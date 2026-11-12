import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import type { LoopRange } from '../../core/playback/contract';
import type { AlignReference } from '../../core/score/edit';
import { EditSession } from '../editing/edit-session';
import { GRIDS } from '../editing/grid';
import { keyAction } from '../editing/keyboard';
import { ScanLink } from '../scan-viewer/scan-link';
import { PlayerSession } from '../session/player-session';
import { FrameClock } from '../transport/frame-clock';
import { RollGesture, type GestureDrag, type GestureOutcome, type RollPointer } from './edit/gesture';
import { noteAt, notesIn } from './edit/hit-test';
import { gridTimes, planAdd, planMove, planResize } from './edit/plan';
import { buildRollModel } from './model/roll-model';
import type { EditOverlay } from './render/draw-edit';
import { GUTTER_W, VOICE_LANE_H, drawRoll, rollLayout } from './render/draw-roll';
import { readRollColors, type RollColors } from './render/roll-colors';
import { rowAt, type RollLayout } from './view/layout';
import { followWindow, timeOf, type TimeWindow } from './view/time-window';

/** Frame height without the voice lane: the rows never shrink when the lane appears. */
const FRAME_H = 320;
const DEFAULT_PX_PER_SEC = 90;
const ZOOM_LIMITS = [15, 600] as const;
/** Pointer travel (px) that turns a click into a loop drag. */
const DRAG_THRESHOLD = 4;
/** Shorter drags are treated as a click. Composition seconds. */
const MIN_LOOP_S = 0.05;
/** Grid lines closer than this (px) are not drawn. */
const MIN_GRID_PX = 6;

const REFERENCES: readonly { id: AlignReference; label: string }[] = [
  { id: 'auto', label: 'авто' },
  { id: 'treble', label: 'верхній стан' },
  { id: 'bass', label: 'нижній стан' },
];

/**
 * Piano roll under the bandura (F8): one row per string + «поза строєм», playhead following `now()`.
 * Click → seek; drag → loop range (O1: no bars); wheel → zoom.
 * Voice lane (F16): when the score has a melody, a narrow strip between ruler and rows with its own pitch axis,
 * drawn in the SAME canvas with the same TimeWindow — so scroll, zoom, playhead, loop and pointer drag are identical
 * to the rows by construction (a drag on the lane selects a loop just like on the rows). Dimmed when voice is off.
 * «Редагувати» (M3a, app/editing EditSession): on the ROWS the pointer edits notes instead (edit/gesture.ts:
 * select, marquee, move, duration; double-click adds), keys go to EditSession (editing/keyboard.ts); ruler and voice
 * lane keep seek / loop. Drags are previewed (edit/plan.ts gives the same snapped result) and applied on release.
 *
 * - model/roll-model.ts — Timeline + missing notes → rows and notes in seconds (pure).
 * - view/time-window.ts — which seconds are visible, x ↔ time; view/layout.ts — rows and note boxes (pure).
 * - model/voice-lane.ts — melody → lane notes + pitch axis (pure).
 * - render/draw-roll.ts — paints one frame on the canvas; render/draw-voice.ts — the lane's notes;
 *   render/draw-edit.ts — grid, selection, drag previews.
 * - edit/ — hit-test.ts (what is under the pointer), gesture.ts (pointer state machine), plan.ts (→ ScoreEdit).
 * Scan (M3b, app/scan-viewer ScanLink): a click on a note (seek or select) reveals it on the scan panel; the edit bar
 * holds the «Скан» toggle and, in «Редагувати», the rhythm repairs («Зсунути далі», «Вирівняти з іншим станом»).
 * This component wires them: repaints from the FrameClock only when time or data changed (O14).
 */
@Component({
  selector: 'app-piano-roll',
  templateUrl: './piano-roll.html',
  styleUrl: './piano-roll.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(document:keydown)': 'keydown($event)' },
})
export class PianoRoll {
  protected readonly session = inject(PlayerSession);
  protected readonly edit = inject(EditSession);
  protected readonly scanLink = inject(ScanLink);
  protected readonly grids = GRIDS;
  protected readonly references = REFERENCES;
  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly model = computed(() => buildRollModel(this.session.instrument, this.session.piece()));
  protected readonly frameHeight = computed(() => FRAME_H + (this.model().voice ? VOICE_LANE_H : 0));

  private pxPerSec = DEFAULT_PX_PER_SEC;
  private size = { width: 0, height: 0 };
  private colors: RollColors | null = null;
  /** Window of the last painted frame: pointer positions are read against what the user sees. */
  private win: TimeWindow | null = null;
  private drag: { x: number; t: number; moved: boolean } | null = null;
  private draft: LoopRange | null = null;
  private readonly gesture = new RollGesture();
  /** Preview of the edit drag in progress (snapped). */
  private preview: Pick<EditOverlay, 'shift' | 'resize' | 'marquee'> = { shift: null, resize: null, marquee: null };
  private dirty = true;
  private lastNow = NaN;

  constructor() {
    effect(() => {
      this.model();
      this.session.loopRange();
      this.session.loopOn();
      this.session.playback().voice;
      this.edit.editing();
      this.edit.grid();
      this.edit.selection();
      this.dirty = true;
    });

    const clock = inject(FrameClock);
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const canvas = this.canvasRef().nativeElement;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const resize = () => {
        const rect = canvas.getBoundingClientRect();
        const dpr = globalThis.devicePixelRatio || 1;
        this.size = { width: rect.width, height: rect.height };
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        this.colors = readRollColors(canvas);
        this.dirty = true;
      };
      resize();
      if (typeof ResizeObserver !== 'undefined') {
        const observer = new ResizeObserver(resize);
        observer.observe(canvas);
        destroyRef.onDestroy(() => observer.disconnect());
      }
      const stop = clock.onFrame((now) => this.paint(ctx, now));
      destroyRef.onDestroy(stop);
    });
  }

  protected pointerDown(e: PointerEvent): void {
    if (!this.win || e.offsetX < GUTTER_W || e.button !== 0) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    const layout = this.layout();
    if (this.edit.editing() && layout && rowAt(layout, e.offsetY) >= 0) {
      const p = this.pointer(e, layout);
      const hit = noteAt(this.model(), layout, p.x, p.y);
      this.outcome(this.gesture.down(p, hit, e.ctrlKey || e.metaKey || e.shiftKey, this.edit.selection()), layout);
      return;
    }
    this.drag = { x: e.offsetX, t: this.timeAt(e.offsetX), moved: false };
  }

  protected pointerMove(e: PointerEvent): void {
    const layout = this.layout();
    if (this.gesture.active && layout) {
      this.showDrag(this.gesture.move(this.pointer(e, layout)));
      return;
    }
    if (this.edit.editing() && !this.drag && layout) this.hover(e, layout);
    if (!this.drag) return;
    if (!this.drag.moved && Math.abs(e.offsetX - this.drag.x) < DRAG_THRESHOLD) return;
    this.drag.moved = true;
    this.draft = { from: this.drag.t, to: this.timeAt(e.offsetX) };
    this.dirty = true;
  }

  protected pointerUp(e: PointerEvent): void {
    const layout = this.layout();
    if (this.gesture.active && layout) {
      const outcome = this.gesture.up(this.pointer(e, layout));
      this.pointerCancel();
      this.outcome(outcome, layout);
      return;
    }
    const drag = this.drag;
    if (!drag) return;
    const t = this.timeAt(e.offsetX);
    if (drag.moved && Math.abs(t - drag.t) >= MIN_LOOP_S) this.session.selectLoop({ from: drag.t, to: t });
    else if (!drag.moved) {
      this.session.seek(t);
      if (layout && rowAt(layout, e.offsetY) >= 0) this.scanLink.reveal(noteAt(this.model(), layout, e.offsetX, e.offsetY)?.id);
    }
    this.pointerCancel();
  }

  protected pointerCancel(): void {
    this.drag = null;
    this.draft = null;
    this.gesture.cancel();
    this.preview = { shift: null, resize: null, marquee: null };
    this.dirty = true;
  }

  /** Double-click on an empty cell of a string row adds a note there (one grid step). */
  protected doubleClick(e: MouseEvent): void {
    const layout = this.layout();
    const score = this.edit.score();
    if (!this.edit.editing() || !layout || !score || e.offsetX < GUTTER_W) return;
    if (noteAt(this.model(), layout, e.offsetX, e.offsetY)) return;
    const add = planAdd(score, this.session.instrument, rowAt(layout, e.offsetY), this.timeAt(e.offsetX), this.edit.grid().step);
    if (add && this.edit.apply(add)) this.edit.select([add.id!]);
  }

  protected wheel(e: WheelEvent): void {
    e.preventDefault();
    const zoomed = this.pxPerSec * Math.exp(-e.deltaY * 0.0015);
    this.pxPerSec = Math.min(ZOOM_LIMITS[1], Math.max(ZOOM_LIMITS[0], zoomed));
    this.dirty = true;
  }

  protected keydown(e: KeyboardEvent): void {
    if (e.defaultPrevented || typing(e.target) || document.querySelector('dialog[open]')) return;
    const action = keyAction(e, this.edit.editing());
    if (action && this.edit.key(action)) e.preventDefault();
  }

  protected setReference(id: string): void {
    const r = REFERENCES.find((x) => x.id === id);
    if (r) this.edit.alignReference.set(r.id);
  }

  protected setGrid(id: string): void {
    const grid = GRIDS.find((g) => g.id === id);
    if (grid) this.edit.grid.set(grid);
  }

  private outcome(o: GestureOutcome, layout: RollLayout): void {
    const score = this.edit.score();
    if (!score) return;
    const step = this.edit.grid().step;
    switch (o.kind) {
      case 'select':
        this.edit.select(o.ids, o.mode);
        this.scanLink.reveal(o.ids[0]);
        break;
      case 'marquee': {
        const ids = notesIn(this.model(), layout, o.box);
        this.edit.select(ids, o.additive ? 'add' : 'replace');
        this.scanLink.reveal(ids[0]);
        break;
      }
      case 'move':
        this.edit.apply(planMove(score, this.session.instrument, [...this.edit.selection()], o.anchorId, o.dt, o.dRows, step).edit);
        break;
      case 'resize': {
        const plan = planResize(score, this.edit.selection(), o.id, o.t, step);
        if (plan) this.edit.apply(plan.edit);
        break;
      }
    }
  }

  private showDrag(drag: GestureDrag | null): void {
    const score = this.edit.score();
    this.preview = { shift: null, resize: null, marquee: null };
    if (drag && score) {
      const step = this.edit.grid().step;
      if (drag.kind === 'marquee') this.preview.marquee = drag.box;
      else if (drag.kind === 'move') {
        const plan = planMove(score, this.session.instrument, [...this.edit.selection()], drag.anchorId, drag.dt, drag.dRows, step);
        this.preview.shift = { dt: plan.dt, dRows: plan.dRows };
      } else {
        const plan = planResize(score, this.edit.selection(), drag.id, drag.t, step);
        if (plan) this.preview.resize = { id: drag.id, t1: plan.t1 };
      }
    }
    this.dirty = true;
  }

  private hover(e: PointerEvent, layout: RollLayout): void {
    const hit = rowAt(layout, e.offsetY) >= 0 ? noteAt(this.model(), layout, e.offsetX, e.offsetY) : null;
    (e.target as HTMLElement).style.cursor = hit ? (hit.edge ? 'ew-resize' : 'move') : '';
  }

  private layout(): RollLayout | null {
    return this.win ? rollLayout(this.model(), this.win, this.size.height) : null;
  }

  private pointer(e: PointerEvent, layout: RollLayout): RollPointer {
    return { x: e.offsetX, y: e.offsetY, t: this.win ? timeOf(this.win, e.offsetX) : 0, row: rowAt(layout, e.offsetY) };
  }

  private timeAt(x: number): number {
    const duration = this.model().duration;
    return this.win ? Math.min(duration, Math.max(0, timeOf(this.win, x))) : 0;
  }

  private overlay(win: TimeWindow): EditOverlay | null {
    if (!this.edit.editing()) return null;
    const score = this.session.piece()?.score;
    const grid = score ? gridTimes(score, this.edit.grid().step, win.start, timeOf(win, win.left + win.width), MIN_GRID_PX / win.pxPerSec) : [];
    return { grid, selection: this.edit.selection(), ...this.preview };
  }

  private paint(ctx: CanvasRenderingContext2D, now: number): void {
    if ((!this.dirty && now === this.lastNow) || !this.colors || this.size.width <= GUTTER_W) return;
    this.dirty = false;
    this.lastNow = now;
    const model = this.model();
    const { width, height } = this.size;
    this.win = followWindow(now, model.duration, GUTTER_W, width - GUTTER_W, this.pxPerSec);
    drawRoll(ctx, {
      model,
      win: this.win,
      now,
      loop: this.session.loopRange(),
      loopOn: this.session.loopOn(),
      draft: this.draft,
      voiceOn: this.session.playback().voice,
      edit: this.overlay(this.win),
      colors: this.colors,
      width,
      height,
    });
  }
}

/** Keys typed into a text field are not editor commands. */
function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(target.type);
}
