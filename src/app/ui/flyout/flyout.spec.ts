import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Icon } from '../icons';
import { Flyout } from './flyout';

@Component({
  imports: [Flyout, Icon],
  template: `<app-flyout label="Петля" [pressed]="on()" align="bottom">
    <app-icon icon name="loop" />
    <button type="button" class="inner" (click)="clicks = clicks + 1">Раз</button>
  </app-flyout>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  on = signal(false);
  clicks = 0;
}

describe('Flyout', () => {
  it('a named trigger targets a popover=auto panel that holds the projected content; aria-pressed follows the input', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.bv-flyout-button')!;
    const panel = el.querySelector<HTMLElement>('.bv-flyout-panel')!;
    expect(trigger.getAttribute('aria-label')).toBe('Петля');
    expect(trigger.getAttribute('popovertarget')).toBe(panel.id);
    expect(panel.getAttribute('popover')).toBe('auto');
    expect(trigger.querySelector('app-icon')).not.toBeNull();
    expect(panel.querySelector('.inner')).not.toBeNull();
    expect(el.querySelector('app-flyout')!.classList.contains('align-bottom')).toBe(true);
    expect(trigger.getAttribute('aria-pressed')).toBe('false');
    f.componentInstance.on.set(true);
    await f.whenStable();
    expect(trigger.getAttribute('aria-pressed')).toBe('true');
  });

  it('opens on the trigger click, stays open after a click inside; close() hides it', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const panel = el.querySelector<HTMLElement>('.bv-flyout-panel')!;
    // jsdom has no popover API: stub it
    let open = false;
    const hide = vi.fn(() => (open = false));
    Object.assign(panel, { hidePopover: hide, matches: (s: string) => s === ':popover-open' && open });
    el.querySelector<HTMLButtonElement>('.bv-flyout-button')!.click();
    open = true; // what the browser does for popovertarget
    panel.querySelector<HTMLButtonElement>('.inner')!.click();
    expect(f.componentInstance.clicks).toBe(1);
    expect(hide).not.toHaveBeenCalled();
    expect(open).toBe(true);
    f.debugElement.children[0].componentInstance.close();
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
