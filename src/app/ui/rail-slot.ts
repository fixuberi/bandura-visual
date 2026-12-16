import { Injectable, type TemplateRef, signal } from '@angular/core';

/**
 * Lets a page add its own tools to the shell's left rail (under the nav icons, after a separator).
 * The page keeps the tools in its own template and hands the `<ng-template>` over; the shell renders it:
 *
 *   <ng-template #railTools> …buttons, <app-flyout>s… </ng-template>
 *   // in the page class:  viewChild.required<TemplateRef<unknown>>('railTools'), then after the first render
 *   // (afterNextRender, so the shell does not change during the same check):
 *   rail.set(tpl);  inject(DestroyRef).onDestroy(() => rail.clear(tpl));   (see pages/composition/composition.ts)
 *
 * `clear(tpl)` only clears when `tpl` is still the current one, so a page that is replaced by another
 * (which already called `set`) does not wipe the newcomer's tools. The slot is a flex column that takes the rest
 * of the rail height (`flex: 1; min-height: 0`), so a tool may grow (the vertical seek).
 */
@Injectable({ providedIn: 'root' })
export class RailSlot {
  private readonly current = signal<TemplateRef<unknown> | null>(null);
  readonly template = this.current.asReadonly();

  set(tpl: TemplateRef<unknown>): void {
    this.current.set(tpl);
  }

  clear(tpl: TemplateRef<unknown>): void {
    if (this.current() === tpl) this.current.set(null);
  }
}
