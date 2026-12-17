import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { EditSession } from '../editing/edit-session';
import { LibrarySession } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { FrameClock } from '../transport/frame-clock';
import type { NoteBox } from './model/scan-index';
import { ScanLink } from './scan-link';
import { followScroll, FollowPause, unionBox } from './view/follow';
import { revealScroll, zoomByWheel, zoomIn, zoomOut, type ScreenBox } from './view/zoom';

interface PageView {
  /** 1-based, = Note.scanBox.page. */
  page: number;
  url: string;
  width: number;
  height: number;
}

/** After Angular has rendered the change (jsdom in unit tests has no requestAnimationFrame). */
const afterPaint = (fn: () => void): unknown => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 16));

/** Clicks this close to a box (screen px) still pick it: heads are a few px wide at «по ширині». */
const CLICK_SLOP_PX = 8;
/** Box outline drawn this far around the head (page px). */
const PAD = 3;

/**
 * «Скан» (M3b): the stored pages of the playing library entry (core/library `pages`: the PNGs Audiveris saw) one under
 * another, with every recognized note's head as a box (Note.scanBox). How it works:
 *
 *   scan-link.ts        shared state + both directions: piano-roll click / selection → `reveal` → scroll here and mark
 *                       it; a click here → `pick` → EditSession selection + seek
 *   model/scan-index.ts boxes per page, hit-test, note → seconds, notes sounding at a second (pure)
 *   view/zoom.ts        zoom steps (1 = fit width), where to scroll to show a box (pure)
 *   view/follow.ts      follow-playback scroll: per axis, smooth, to the newest notes; 3 s rest after a manual scroll (pure)
 *   this component      loads pages (Blob → object URL, revoked on destroy), draws <img> + an SVG of boxes per page;
 *                       selection / focus are Angular bindings, the playback highlight is per frame (FrameClock) by
 *                       toggling a class on the boxes — outside change detection, like the bandura (O14)
 * Old entries without boxes still show their pages; files have no pages.
 */
@Component({
  selector: 'app-scan-viewer',
  templateUrl: './scan-viewer.html',
  styleUrl: './scan-viewer.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScanViewer {
  protected readonly link = inject(ScanLink);
  protected readonly session = inject(PlayerSession);
  private readonly edit = inject(EditSession);
  private readonly library = inject(LibrarySession);
  private readonly scroller = viewChild<ElementRef<HTMLElement>>('scroller');
  protected readonly pad = PAD;

  protected readonly pages = signal<PageView[]>([]);
  protected readonly loading = signal(false);
  protected readonly zoom = signal(1);
  private readonly panelWidth = signal(0);
  /** Screen width of every page. */
  protected readonly pageWidth = computed(() => Math.max(50, this.panelWidth() * this.zoom()));
  protected readonly selection = computed(() => this.edit.selection());
  protected readonly focusId = computed(() => this.link.focus()?.id ?? null);
  private loadedFor: string | null = null;
  private sounding: string[] = [];
  /** The newest notes the follow scroll last handled. */
  private leading: string[] = [];
  private readonly pause = new FollowPause();
  /** After a pause: scroll to the current notes even if they did not change. */
  private catchUp = false;
  /** The last smooth scroll issued (F6); null once reached or the user took over. */
  private inFlight: { top: number; left: number; at: number } | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.setPages([]));

    effect(() => {
      const id = this.session.piece()?.compositionId ?? null;
      untracked(() => void this.load(id));
    });

    // Roll → scan: scroll to the revealed note once its page is rendered (not on zoom: rezoom keeps the view).
    effect(() => {
      const focus = this.link.focus();
      this.pages();
      if (focus) untracked(() => afterPaint(() => this.scrollTo(focus.id, 'smooth')));
    });

    const clock = inject(FrameClock);
    afterNextRender(() => {
      const el = this.scroller()?.nativeElement;
      if (el) {
        const measure = () => this.panelWidth.set(el.clientWidth - 16);
        measure();
        if (typeof ResizeObserver !== 'undefined') {
          const observer = new ResizeObserver(measure);
          observer.observe(el);
          destroyRef.onDestroy(() => observer.disconnect());
        }
      }
      destroyRef.onDestroy(clock.onFrame((now) => this.frame(now)));
    });
  }

  protected zoomIn(): void {
    this.rezoom(zoomIn(this.zoom()));
  }

  protected zoomOut(): void {
    this.rezoom(zoomOut(this.zoom()));
  }

  protected fit(): void {
    this.rezoom(1);
  }

  protected wheel(e: WheelEvent): void {
    this.touch();
    if (!e.ctrlKey) return;
    e.preventDefault();
    this.rezoom(zoomByWheel(this.zoom(), e.deltaY));
  }

  protected setFollow(on: boolean): void {
    this.link.followPlayback.set(on);
    if (!on) this.mark([]);
  }

  /** A click on a page: the box under it (or nearest within a few screen px) → pick. */
  protected click(e: MouseEvent, page: PageView): void {
    const rect = (e.currentTarget as Element).getBoundingClientRect();
    if (!rect.width) return;
    const scale = rect.width / page.width;
    const x = (e.clientX - rect.left) / scale;
    const y = (e.clientY - rect.top) / scale;
    const hit = this.link.index().hit(page.page, x, y, CLICK_SLOP_PX / scale);
    if (hit) this.link.pick(hit.id);
  }

  protected boxes(page: PageView): readonly NoteBox[] {
    return this.link.index().boxes(page.page);
  }

  /** Keeps the point in the middle of the panel where it was while zooming. */
  private rezoom(z: number): void {
    const el = this.scroller()?.nativeElement;
    const old = this.zoom();
    if (z === old) return;
    const cy = el ? (el.scrollTop + el.clientHeight / 2) / old : 0;
    const cx = el ? (el.scrollLeft + el.clientWidth / 2) / old : 0;
    this.zoom.set(z);
    if (el) afterPaint(() => el.scrollTo({ top: cy * z - el.clientHeight / 2, left: cx * z - el.clientWidth / 2 }));
  }

  private async load(compositionId: string | null): Promise<void> {
    if (compositionId === this.loadedFor) return;
    this.loadedFor = compositionId;
    this.setPages([]);
    if (!compositionId) return;
    this.loading.set(true);
    try {
      const stored = await this.library.pages(compositionId);
      if (this.loadedFor !== compositionId) return;
      this.setPages(stored.map((p) => ({ page: p.index + 1, url: URL.createObjectURL(p.png), width: p.width, height: p.height })));
    } finally {
      if (this.loadedFor === compositionId) this.loading.set(false);
    }
  }

  private setPages(pages: PageView[]): void {
    for (const p of this.pages()) URL.revokeObjectURL(p.url);
    this.pages.set(pages);
  }

  /** A note's box on the scroller's content, screen px (page offset and the outline pad included). */
  private screenBox(el: HTMLElement, box: NoteBox): ScreenBox | null {
    const page = this.pages().find((p) => p.page === box.page);
    const pageEl = el.querySelector<HTMLElement>(`[data-page="${box.page}"]`);
    if (!page || !pageEl) return null;
    const scale = this.pageWidth() / page.width;
    return { x: pageEl.offsetLeft + (box.x - PAD) * scale, y: pageEl.offsetTop + (box.y - PAD) * scale, w: (box.w + 2 * PAD) * scale, h: (box.h + 2 * PAD) * scale };
  }

  private scrollTo(id: string, behavior: ScrollBehavior): void {
    const el = this.scroller()?.nativeElement;
    const box = this.link.index().box(id);
    const screen = el && box ? this.screenBox(el, box) : null;
    if (!el || !screen) return;
    const target = revealScroll(screen, { top: el.scrollTop, left: el.scrollLeft, width: el.clientWidth, height: el.clientHeight });
    if (target) el.scrollTo({ ...target, behavior });
  }

  /** The user took the scroll: following rests for 3 s, then catches up with one move. */
  protected touch(): void {
    this.pause.touch(performance.now());
    this.inFlight = null;
    this.catchUp = true;
  }

  /** Per frame: highlight the sounding notes; while playing, keep the newest ones in view (one smooth move per need). */
  private frame(now: number): void {
    if (!this.link.followPlayback() || !this.pages().length) return;
    const index = this.link.index();
    const ids = index.soundingAt(now);
    if (ids.length !== this.sounding.length || ids.some((id, i) => id !== this.sounding[i])) this.mark(ids);
    if (!this.session.playing()) return;
    const leading = index.leadingAt(now);
    const changed = leading.length !== this.leading.length || leading.some((id, i) => id !== this.leading[i]);
    if (!changed && !this.catchUp) return;
    if (this.pause.paused(performance.now())) return;
    this.leading = leading;
    this.catchUp = false;
    this.followTo(leading);
  }

  private followTo(ids: string[]): void {
    const el = this.scroller()?.nativeElement;
    const first = ids.length ? this.link.index().box(ids[0]) : null;
    if (!el || !first) return;
    const boxes = ids.flatMap((id) => {
      const b = this.link.index().box(id);
      const s = b && b.page === first.page ? this.screenBox(el, b) : null;
      return s ? [s] : [];
    });
    if (!boxes.length) return;
    // F6: while a smooth scroll is in flight, judge against where it is going, not where it is.
    const flight = this.inFlight;
    if (flight && (performance.now() - flight.at > 1500 || (Math.abs(el.scrollTop - flight.top) < 2 && Math.abs(el.scrollLeft - flight.left) < 2))) this.inFlight = null;
    const from = this.inFlight ?? { top: el.scrollTop, left: el.scrollLeft };
    const move = followScroll(unionBox(boxes), { ...from, width: el.clientWidth, height: el.clientHeight });
    if (!move) return;
    const top = move.top ?? from.top;
    const left = move.left ?? from.left;
    this.inFlight = { top, left, at: performance.now() };
    el.scrollTo({ top, left, behavior: 'smooth' });
  }

  private mark(ids: string[]): void {
    const el = this.scroller()?.nativeElement;
    if (!el) return;
    const toggle = (list: string[], on: boolean) => {
      for (const id of list) el.querySelectorAll(`rect[data-id="${id}"]`).forEach((r) => r.classList.toggle('sounding', on));
    };
    toggle(this.sounding, false);
    toggle(ids, true);
    this.sounding = ids;
  }
}
