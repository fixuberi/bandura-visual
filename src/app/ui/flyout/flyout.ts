import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, input, viewChild } from '@angular/core';

let nextId = 0;

/**
 * A rail tool that opens a panel to its right (K8), on the native `popover` attribute with CSS anchor positioning
 * (as ui/menu, but a separate component: the menu closes on every button click, a flyout holds live controls):
 *
 *   <app-flyout label="Вигляд" [pressed]="showLabels()" align="bottom">
 *     <app-icon icon name="view" />          <!-- the trigger content: [icon] slot -->
 *     <h3>Вигляд</h3> <label><input type="checkbox" …> Назви струн</label>   <!-- the panel: default slot -->
 *   </app-flyout>
 *
 * Clicks inside the panel do not close it; an outside click and Esc do (popover="auto"). `close()` closes it from code.
 * `pressed` = the feature is on → `aria-pressed` + ink background. `align`: 'top' (default, panel's top edge level with the
 * trigger) or 'bottom' (bottom edges level, for tools low in the rail). The trigger look is the global `.bv-rail-tool`
 * (src/styles/rail.scss, shared with plain rail buttons); panel styles are not encapsulated (projected content), under `.bv-flyout`.
 */
@Component({
  selector: 'app-flyout',
  templateUrl: './flyout.html',
  styleUrl: './flyout.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'bv-flyout', '[class.align-bottom]': "align() === 'bottom'" },
})
export class Flyout {
  /** Name of the tool (aria-label, tooltip, panel name). */
  readonly label = input.required<string>();
  /** The tool's feature is on (loop, labels, recording). */
  readonly pressed = input(false);
  readonly align = input<'top' | 'bottom'>('top');

  protected readonly id = `bv-flyout-${++nextId}`;
  protected readonly anchor = `--${this.id}`;
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  close(): void {
    const p = this.panel().nativeElement;
    if (typeof p.hidePopover === 'function' && p.matches(':popover-open')) p.hidePopover();
  }
}
