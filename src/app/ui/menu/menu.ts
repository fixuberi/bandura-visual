import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, input, viewChild } from '@angular/core';

let nextId = 0;

/**
 * A «⋯» button with a dropdown of actions (W12), on the native `popover` attribute (B9, no CDK):
 *
 *   <app-menu>
 *     <button type="button" (click)="rename()">Перейменувати</button>
 *     <hr />
 *     <button type="button" class="danger" (click)="toTrash()">У кошик</button>
 *   </app-menu>
 *
 * Items are projected buttons (`hr` = separator, `.danger` = destructive). The browser closes the popover on an
 * outside click and on Esc (popover="auto"); a click on an item closes it here. The list sits under the button,
 * right edges aligned (CSS anchor positioning). Styles are not encapsulated (projected items), all under `.bv-menu`.
 */
@Component({
  selector: 'app-menu',
  templateUrl: './menu.html',
  styleUrl: './menu.scss',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'bv-menu', '[class.align-start]': "align() === 'start'", '[class.text]': "trigger() !== '⋯'" },
})
export class Menu {
  /** Name of the button (aria-label, tooltip). */
  readonly label = input('Дії');
  /** Text of the trigger button; «⋯» by default. Any other text gets the normal button look. */
  readonly trigger = input('⋯');
  /** The trigger in the primary button style. */
  readonly primary = input(false);
  /** Which edge of the trigger the list lines up with: 'end' (default, for «⋯» at a row's end) or 'start'. */
  readonly align = input<'start' | 'end'>('end');

  protected readonly id = `bv-menu-${++nextId}`;
  protected readonly anchor = `--${this.id}`;
  private readonly list = viewChild.required<ElementRef<HTMLElement>>('list');

  protected chosen(e: Event): void {
    if ((e.target as Element | null)?.closest('button')) this.close();
  }

  close(): void {
    const list = this.list().nativeElement;
    if (typeof list.hidePopover === 'function' && list.matches(':popover-open')) list.hidePopover();
  }
}
