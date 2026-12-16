import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * The app's icons: one record of SVG path data (24×24 viewBox, from the wireframes' icon set) + `<app-icon name="play" />`.
 * Line icons are stroked with `currentColor` (1.7 wide, round caps); `play` and `pause` are solid shapes (filled).
 * The icon takes the text colour and is 24×24 px; it is decorative (`aria-hidden`), name the button instead.
 */
export const ICONS = {
  // navigation
  library: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5.5l3.4-1 3.3 15-3.4 1z',
  composition: 'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM9 18V5l11-2v12M20 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
  instruments: 'M12 2.5v8.5M10 3.5h4M6.5 15.5c0-3.5 2.5-5 5.5-5s5.5 1.5 5.5 5-2.5 6-5.5 6-5.5-2.5-5.5-6zM10 14.5l4-.5',
  // composition rail
  open: 'M3 6.5h6l2 2h10v10.5H3z',
  play: 'M7 4.5l12.5 7.5L7 19.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  loop: 'M4 12a6 6 0 0 1 6-6h9m-3-3 3 3-3 3M20 12a6 6 0 0 1-6 6H5m3 3-3-3 3-3',
  view: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  edit: 'M4 20l4.5-1L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
} as const;

export type IconName = keyof typeof ICONS;

const FILLED: ReadonlySet<IconName> = new Set<IconName>(['play', 'pause']);

@Component({
  selector: 'app-icon',
  template: `<svg viewBox="0 0 24 24" aria-hidden="true" [class.filled]="filled()"><path [attr.d]="path()" /></svg>`,
  styles: `
    :host {
      display: inline-flex;
    }
    svg {
      width: 24px;
      height: 24px;
      fill: none;
      stroke: currentColor;
      stroke-width: 1.7;
      stroke-linecap: round;
      stroke-linejoin: round;
    }
    svg.filled {
      fill: currentColor;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Icon {
  readonly name = input.required<IconName>();
  protected readonly path = computed(() => ICONS[this.name()]);
  protected readonly filled = computed(() => FILLED.has(this.name()));
}
