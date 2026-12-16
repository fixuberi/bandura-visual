import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input } from '@angular/core';
import { FrameClock } from '../transport/frame-clock';
import { PlayerSession } from '../session/player-session';
import { TAILPIECE, VIEW_BOX, drawStrings } from './drawing/string-decor';
import { StringPainter } from './highlight/paint-strings';
import { NEXT_WINDOW_S, createHighlighter } from './highlight/string-highlights';
import { StringPreview } from './string-preview';

/**
 * The bandura picture (F1, D5) and its highlighting (F7).
 *
 * - bandura-view.html — line art traced from inputs/bandura-narodna-drawing.jpg (viewBox = drawing px):
 *   body outline, rosette, head with pegs, nut, bridge, tailpiece. Strings come from the layout geometry
 *   (core/instrument/layout.ts) — the single source of string positions; labels are the active bandura's names.
 * - drawing/ — labels and tails derived from that geometry.
 * - highlight/ — per frame: Timeline events + now → «now» / «next» per string (string-highlights.ts),
 *   then direct SVG class changes (paint-strings.ts). Angular renders the SVG once and is not involved per frame (O14).
 * - string-preview.ts — strings shown outside playback (chord sheet hover) → class `is-chord`.
 */
@Component({
  selector: 'app-bandura-view',
  templateUrl: './bandura-view.html',
  styleUrl: './bandura-view.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BanduraView {
  readonly showLabels = input(true);

  private readonly session = inject(PlayerSession);
  protected readonly viewBox = `${VIEW_BOX.x} ${VIEW_BOX.y} ${VIEW_BOX.width} ${VIEW_BOX.height}`;
  protected readonly tailpiece = TAILPIECE;
  /** Names follow the active bandura (N10); ids and geometry are the same for every bandura, so the SVG elements stay. */
  protected readonly strings = computed(() => drawStrings(this.session.instrument().strings));
  private readonly highlighter = computed(() => createHighlighter(this.session.piece()?.timeline.events ?? []));

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const clock = inject(FrameClock);
    const destroyRef = inject(DestroyRef);
    const injector = inject(Injector);
    const preview = inject(StringPreview);
    afterNextRender(() => {
      const elements = new Map<string, SVGElement>();
      host.querySelectorAll<SVGElement>('[data-string]').forEach((el) => elements.set(el.dataset['string'] ?? '', el));
      const painter = new StringPainter(elements);
      const stop = clock.onFrame((now) => {
        const lookahead = NEXT_WINDOW_S * this.session.playback().tempoFactor;
        painter.paint(this.highlighter()(now, lookahead));
      });
      destroyRef.onDestroy(stop);
      effect(
        () => {
          const shown = preview.strings();
          for (const [id, el] of elements) el.classList.toggle('is-chord', shown.has(id));
        },
        { injector },
      );
    });
  }
}
