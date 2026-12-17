import { ChangeDetectionStrategy, Component, DestroyRef, TemplateRef, inject, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { App } from '../app';
import { provideRouter } from '@angular/router';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { RailSlot } from './rail-slot';

@Component({
  template: `<ng-template #tools><button class="tool">T</button></ng-template>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class Page {
  private readonly rail = inject(RailSlot);
  private readonly tpl = viewChild.required<TemplateRef<unknown>>('tools');
  constructor() {
    inject(DestroyRef).onDestroy(() => this.rail.clear(this.tpl()));
  }
  register(): void {
    this.rail.set(this.tpl());
  }
}

describe('RailSlot', () => {
  it('a page template renders inside the shell rail; clearing on destroy removes it', async () => {
    // the shell's «Відкрити» dialog reaches the player
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }] });
    const shell = TestBed.createComponent(App);
    await shell.whenStable();
    const el = shell.nativeElement as HTMLElement;
    expect(el.querySelector('.rail .slot')).toBeNull();

    const page = TestBed.createComponent(Page);
    await page.whenStable();
    page.componentInstance.register();
    await shell.whenStable();
    expect(el.querySelector('.rail .slot .tool')).not.toBeNull();

    page.destroy();
    await shell.whenStable();
    expect(el.querySelector('.rail .tool')).toBeNull();
  });

  it('clear() ignores a template that is no longer current', () => {
    const slot = TestBed.inject(RailSlot);
    const a = {} as TemplateRef<unknown>;
    const b = {} as TemplateRef<unknown>;
    slot.set(a);
    slot.set(b);
    slot.clear(a);
    expect(slot.template()).toBe(b);
    slot.clear(b);
    expect(slot.template()).toBeNull();
  });
});
