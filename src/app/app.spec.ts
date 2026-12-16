import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { App } from './app';
import { appConfig } from './app.config';

describe('App shell and routes', () => {
  beforeEach(async () => {
    // jsdom has no canvas; the roll skips painting when there is no 2D context.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await TestBed.configureTestingModule({ imports: [App], providers: appConfig.providers }).compileComponents();
  });

  afterEach(() => vi.restoreAllMocks());

  it('renders the rail with three links', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const links = [...(fixture.nativeElement as HTMLElement).querySelectorAll('nav a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/library', '/composition', '/instruments']);
    expect(links.map((a) => a.getAttribute('aria-label'))).toEqual(['Бібліотека', 'Композиція', 'Інструменти']);
  });

  it('starts on the library; unknown paths go there too', async () => {
    const router = TestBed.inject(Router);
    const location = TestBed.inject(Location);
    await router.navigateByUrl('/');
    expect(location.path()).toBe('/library');
    await router.navigateByUrl('/nowhere/at/all');
    expect(location.path()).toBe('/library');
  });

  it('marks the active page with aria-current and renders the composition screen', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/composition');
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const current = (fixture.nativeElement as HTMLElement).querySelector('nav a[aria-current="page"]');
    expect(current?.getAttribute('href')).toBe('/composition');
    const el = harness.routeNativeElement as HTMLElement;
    expect(el.querySelector('app-piece-header h1')?.textContent?.trim()).toBe('Нічого не відкрито');
    // the page's tools are in the shell rail
    expect((fixture.nativeElement as HTMLElement).querySelector('.rail .slot button[aria-label="Грати (пробіл)"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-string]').length).toBe(21);
    expect(el.querySelectorAll('.labels text').length).toBe(21);
  });

  it('shows the library and instruments pages', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/library');
    expect((harness.routeNativeElement as HTMLElement).querySelector('h1')?.textContent).toBe('Бібліотека');
    await harness.navigateByUrl('/instruments');
    expect((harness.routeNativeElement as HTMLElement).querySelector('h1')?.textContent).toBe('Інструменти');
  });
});
