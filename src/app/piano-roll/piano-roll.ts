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
import { PlayerSession } from '../session/player-session';
import { FrameClock } from '../transport/frame-clock';
import { buildRollModel } from './model/roll-model';
import { GUTTER_W, VOICE_LANE_H, drawRoll } from './render/draw-roll';
import { readRollColors, type RollColors } from './render/roll-colors';
import { followWindow, timeOf, type TimeWindow } from './view/time-window';

/** Frame height without the voice lane: the rows never shrink when the lane appears. */
const FRAME_H = 320;
const DEFAULT_PX_PER_SEC = 90;
const ZOOM_LIMITS = [15, 600] as const;
/** Pointer travel (px) that turns a click into a loop drag. */
const DRAG_THRESHOLD = 4;
/** Shorter drags are treated as a click. Composition seconds. */
const MIN_LOOP_S = 0.05;

/**
 * Piano roll under the bandura (F8): one row per string + «поза строєм», playhead following `now()`.
 * Click → seek; drag → loop range (O1: no bars); wheel → zoom.
 * Voice lane (F16): when the score has a melody, a narrow strip between ruler and rows with its own pitch axis,
 * drawn in the SAME canvas with the same TimeWindow — so scroll, zoom, playhead, loop and pointer drag are identical
 * to the rows by construction (a drag on the lane selects a loop just like on the rows). Dimmed when voice is off.
 *
 * - model/roll-model.ts — Timeline + missing notes → rows and notes in seconds (pure).
 * - view/time-window.ts — which seconds are visible, x ↔ time (pure).
 * - model/voice-lane.ts — melody → lane notes + pitch axis (pure).
 * - render/draw-roll.ts — paints one frame on the canvas; render/draw-voice.ts — the lane's notes.
 * This component wires them: repaints from the FrameClock only when time or data changed (O14).
 */
@Component({
  selector: 'app-piano-roll',
  templateUrl: './piano-roll.html',
  styleUrl: './piano-roll.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PianoRoll {
  protected readonly session = inject(PlayerSession);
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
  private dirty = true;
  private lastNow = NaN;

  constructor() {
    effect(() => {
      this.model();
      this.session.loopRange();
      this.session.loopOn();
      this.session.playback().voice;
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
    this.drag = { x: e.offsetX, t: this.timeAt(e.offsetX), moved: false };
  }

  protected pointerMove(e: PointerEvent): void {
    if (!this.drag) return;
    if (!this.drag.moved && Math.abs(e.offsetX - this.drag.x) < DRAG_THRESHOLD) return;
    this.drag.moved = true;
    this.draft = { from: this.drag.t, to: this.timeAt(e.offsetX) };
    this.dirty = true;
  }

  protected pointerUp(e: PointerEvent): void {
    const drag = this.drag;
    if (!drag) return;
    const t = this.timeAt(e.offsetX);
    if (drag.moved && Math.abs(t - drag.t) >= MIN_LOOP_S) this.session.selectLoop({ from: drag.t, to: t });
    else if (!drag.moved) this.session.seek(t);
    this.pointerCancel();
  }

  protected pointerCancel(): void {
    this.drag = null;
    this.draft = null;
    this.dirty = true;
  }

  protected wheel(e: WheelEvent): void {
    e.preventDefault();
    const zoomed = this.pxPerSec * Math.exp(-e.deltaY * 0.0015);
    this.pxPerSec = Math.min(ZOOM_LIMITS[1], Math.max(ZOOM_LIMITS[0], zoomed));
    this.dirty = true;
  }

  private timeAt(x: number): number {
    const duration = this.model().duration;
    return this.win ? Math.min(duration, Math.max(0, timeOf(this.win, x))) : 0;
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
      colors: this.colors,
      width,
      height,
    });
  }
}
