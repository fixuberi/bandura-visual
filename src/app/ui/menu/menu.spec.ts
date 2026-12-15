import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Menu } from './menu';

@Component({
  imports: [Menu],
  template: `<app-menu><button type="button" (click)="picked = 'a'">А</button><hr /><button type="button" class="danger">Б</button></app-menu>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Host {
  picked = '';
}

describe('Menu', () => {
  it('a «⋯» button named «Дії» targets its popover; items are projected; a click on an item runs it and closes the list', async () => {
    const f = TestBed.createComponent(Host);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.bv-menu-button')!;
    const list = el.querySelector<HTMLElement>('.bv-menu-list')!;
    expect(trigger.getAttribute('aria-label')).toBe('Дії');
    expect(trigger.getAttribute('title')).toBe('Дії');
    expect(list.getAttribute('popover')).toBe('auto');
    expect(trigger.getAttribute('popovertarget')).toBe(list.id);
    expect([...list.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['А', 'Б']);

    // jsdom has no popover API: stub it to see that a choice closes the list
    const hide = vi.fn();
    Object.assign(list, { hidePopover: hide, matches: (s: string) => s === ':popover-open' });
    list.querySelector('button')!.click();
    expect(f.componentInstance.picked).toBe('a');
    expect(hide).toHaveBeenCalledTimes(1);
    list.click(); // padding, not an item
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('a text trigger with the primary style and start alignment', async () => {
    @Component({
      imports: [Menu],
      template: '<app-menu trigger="Відкрити ▾" label="Відкрити" align="start" [primary]="true"><button type="button">А</button></app-menu>',
      changeDetection: ChangeDetectionStrategy.OnPush,
    })
    class TextHost {}
    const f = TestBed.createComponent(TextHost);
    await f.whenStable();
    const el = f.nativeElement as HTMLElement;
    const trigger = el.querySelector<HTMLButtonElement>('.bv-menu-button')!;
    expect(trigger.textContent?.trim()).toBe('Відкрити ▾');
    expect(trigger.classList.contains('primary')).toBe(true);
    expect(trigger.getAttribute('aria-label')).toBe('Відкрити');
    expect(el.querySelector('app-menu')!.classList.contains('align-start')).toBe(true);
  });
});
