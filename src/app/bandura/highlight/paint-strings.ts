import type { StringHighlight } from './string-highlights';

/**
 * Writes highlights straight into the SVG (O14): classes `is-now` / `is-next` / `hand-l` / `hand-r` and the
 * custom property `--approach` on each string's <g>. Looks are in bandura-view.scss. Touches the DOM only when a
 * string's state changes.
 */
export class StringPainter {
  private readonly last = new Map<string, string>();

  constructor(private readonly elements: ReadonlyMap<string, SVGElement>) {}

  paint(highlights: ReadonlyMap<string, StringHighlight>): void {
    for (const [id, el] of this.elements) {
      const h = highlights.get(id);
      const approach = h?.phase === 'next' ? Math.round(h.approach * 20) / 20 : 1;
      const key = h ? `${h.phase}|${h.hand ?? ''}|${approach}` : '';
      if (this.last.get(id) === key) continue;
      this.last.set(id, key);
      el.classList.toggle('is-now', h?.phase === 'now');
      el.classList.toggle('is-next', h?.phase === 'next');
      el.classList.toggle('hand-l', h?.hand === 'L');
      el.classList.toggle('hand-r', h?.hand === 'R');
      el.style.setProperty('--approach', String(approach));
    }
  }
}
