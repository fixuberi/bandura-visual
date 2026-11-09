import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { appConfig } from './app.config';

describe('App', () => {
  beforeEach(async () => {
    // jsdom has no canvas; the roll skips painting when there is no 2D context.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    await TestBed.configureTestingModule({ imports: [App], providers: appConfig.providers }).compileComponents();
  });

  afterEach(() => vi.restoreAllMocks());

  it('renders the player screen in Ukrainian with 21 strings', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('h1')?.textContent).toContain('Бандура');
    expect(el.textContent).toContain('Відкрити демо');
    expect(el.querySelectorAll('[data-string]').length).toBe(21);
    expect(el.querySelectorAll('.labels text').length).toBe(21);
  });
});
