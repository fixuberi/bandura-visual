import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { fixture } from '../../../../core/fixtures/load';
import { importMusicXml } from '../../../../core/score';
import { EditSession } from '../../../editing/edit-session';
import { ScanLink } from '../../../scan-viewer/scan-link';
import { PlayerSession } from '../../../session/player-session';
import { SilentTransport } from '../../../transport/silent-transport';
import { TRANSPORT } from '../../../transport/transport.token';
import { CompositionView } from '../composition-view';
import { CompositionRail } from './rail';

describe('CompositionRail', () => {
  let f: ComponentFixture<CompositionRail>;
  let el: HTMLElement;
  let session: PlayerSession;

  const load = () => session.load('Пісня', importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')));
  const tool = (label: string) => {
    const b = el.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    if (!b) throw new Error(`no tool «${label}»`);
    return b;
  };
  /** The panel of the flyout named `label`. */
  const panel = (label: string) => el.querySelector<HTMLElement>(`.bv-flyout-panel[aria-label="${label}"]`)!;
  const button = (text: string, root: ParentNode = el) => {
    const b = [...root.querySelectorAll('button')].find((x) => x.textContent?.trim().startsWith(text));
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };
  const checkbox = (text: string, root: ParentNode) => {
    const label = [...root.querySelectorAll('label')].find((l) => l.textContent?.trim().startsWith(text));
    return label!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }],
    });
    session = TestBed.inject(PlayerSession);
    f = TestBed.createComponent(CompositionRail);
    el = f.nativeElement;
    await f.whenStable();
  });

  it('play / pause: disabled without a piece; toggles playback; the label follows', async () => {
    expect(tool('Грати (пробіл)').disabled).toBe(true);
    load();
    await f.whenStable();
    tool('Грати (пробіл)').click();
    expect(session.playing()).toBe(true);
    await f.whenStable();
    expect(tool('Пауза (пробіл)').title).toBe('Пауза (пробіл)');
    expect(el.querySelector('.time .dim')?.textContent?.trim()).toMatch(/^\d+:\d\d\.\d$/);
    expect(el.querySelector<HTMLInputElement>('input.seek')!.max).toBe(String(session.piece()!.timeline.duration));
  });

  it('«Відкрити»: the desktop-only items are hidden in a browser; «З бібліотеки…» goes to «Бібліотека»', async () => {
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const open = panel('Відкрити');
    expect([...open.querySelectorAll('button')].map((b) => b.textContent?.trim().split(' ')[0])).toEqual(['Файл…', 'З', 'Демо']);
    button('З бібліотеки…', open).click();
    expect(nav).toHaveBeenCalledWith(['/library']);
  });

  it('«Вигляд» toggles the string names and the «Скан» panel (disabled without a piece)', async () => {
    const view = TestBed.inject(CompositionView);
    const link = TestBed.inject(ScanLink);
    const names = checkbox('Назви струн', panel('Вигляд'));
    expect(names.checked).toBe(true);
    names.click();
    expect(view.showLabels()).toBe(false);
    expect(checkbox('Панель «Скан»', panel('Вигляд')).disabled).toBe(true);
    load();
    await f.whenStable();
    checkbox('Панель «Скан»', panel('Вигляд')).click();
    expect(link.open()).toBe(true);
  });

  it('✎ toggles editing and is pressed while on', async () => {
    const edit = TestBed.inject(EditSession);
    expect(tool('Редагувати').disabled).toBe(true);
    load();
    await f.whenStable();
    tool('Редагувати').click();
    await f.whenStable();
    expect(edit.editing()).toBe(true);
    expect(tool('Редагувати').getAttribute('aria-pressed')).toBe('true');
    tool('Редагувати').click();
    expect(edit.editing()).toBe(false);
  });

  it('«Цикл» is pressed while the loop is on; «Скинути» clears it', async () => {
    load();
    session.selectLoop({ from: 0.5, to: 1.5 });
    await f.whenStable();
    expect(tool('Цикл').getAttribute('aria-pressed')).toBe('true');
    expect(panel('Цикл').textContent).toContain('0:00.5–0:01.5');
    button('Скинути', panel('Цикл')).click();
    await f.whenStable();
    expect(session.loopRange()).toBeNull();
    expect(tool('Цикл').getAttribute('aria-pressed')).toBe('false');
  });

  it('«Запис» hosts the recorder; no time under the mic while idle', () => {
    expect(panel('Запис').querySelector('app-recorder button.rec')).not.toBeNull();
    expect(tool('Запис').getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector<HTMLElement>('.rec-time')!.hidden).toBe(true);
  });
});
