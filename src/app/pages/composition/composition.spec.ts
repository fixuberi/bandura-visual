import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { fixture } from '../../../core/fixtures/load';
import { importMusicXml } from '../../../core/score';
import { App } from '../../app';
import { EditSession } from '../../editing/edit-session';
import { ScanLink } from '../../scan-viewer/scan-link';
import { PlayerSession } from '../../session/player-session';
import { SilentTransport } from '../../transport/silent-transport';
import { TRANSPORT } from '../../transport/transport.token';
import { RailSlot } from '../../ui/rail-slot';
import { CompositionPage } from './composition';

describe('CompositionPage', () => {
  let f: ComponentFixture<CompositionPage>;
  let el: HTMLElement;
  let session: PlayerSession;

  const load = () => session.load('Пісня', importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')));
  const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit = {}, target: EventTarget = document.body) => {
    const e = new KeyboardEvent(type, { key: ' ', code: 'Space', bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(e);
    return e;
  };
  const button = (text: string) => {
    const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === text);
    if (!b) throw new Error(`no button «${text}»`);
    return b;
  };

  beforeEach(async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null); // jsdom has no canvas
    TestBed.configureTestingModule({
      providers: [provideRouter([]), { provide: TRANSPORT, useValue: new SilentTransport(() => 0) }],
    });
    session = TestBed.inject(PlayerSession);
    f = TestBed.createComponent(CompositionPage);
    el = f.nativeElement;
    await f.whenStable();
  });

  afterEach(() => vi.restoreAllMocks());

  it('renders the stage, «Звук» and the roll; the rail tools go to the shell rail and leave it on destroy', async () => {
    const shell = TestBed.createComponent(App);
    await shell.whenStable();
    const rail = shell.nativeElement as HTMLElement;
    expect(el.querySelector('app-bandura-view')).not.toBeNull();
    expect(el.querySelector('app-piece-header h1')?.textContent?.trim()).toBe('Нічого не відкрито');
    expect(el.querySelector('app-sound-bar')).not.toBeNull();
    expect(el.querySelector('app-piano-roll')).not.toBeNull();
    expect(el.querySelector('app-edit-bar')).toBeNull();
    expect(el.querySelector('app-composition-rail')).toBeNull(); // not in the page itself
    expect(TestBed.inject(RailSlot).template()).not.toBeNull();
    expect(rail.querySelector('.rail .slot app-composition-rail button[aria-label="Грати (пробіл)"]')).not.toBeNull();

    f.destroy();
    await shell.whenStable();
    expect(TestBed.inject(RailSlot).template()).toBeNull();
    expect(rail.querySelector('app-composition-rail')).toBeNull();
  });

  it('Space toggles playback, also while editing; the keyup is swallowed too', async () => {
    expect(key('keydown').defaultPrevented).toBe(true); // nothing loaded: no-op, still not the button's
    expect(session.playing()).toBe(false);
    load();
    key('keyup');
    key('keydown');
    expect(session.playing()).toBe(true);
    expect(key('keyup').defaultPrevented).toBe(true);
    key('keydown', { repeat: true }); // held down: once
    expect(session.playing()).toBe(true);
    key('keyup');
    TestBed.inject(EditSession).setEditing(true);
    key('keydown');
    expect(session.playing()).toBe(false);
  });

  it('Space is left alone while typing, with a modifier or with a dialog open', () => {
    load();
    const input = document.body.appendChild(document.createElement('input'));
    const checkbox = document.body.appendChild(Object.assign(document.createElement('input'), { type: 'checkbox' }));
    const dialog = document.createElement('dialog');
    try {
      expect(key('keydown', {}, input).defaultPrevented).toBe(false);
      expect(key('keyup', {}, input).defaultPrevented).toBe(false);
      for (const mod of ['ctrlKey', 'shiftKey', 'altKey', 'metaKey']) expect(key('keydown', { [mod]: true }).defaultPrevented).toBe(false);
      document.body.appendChild(dialog).setAttribute('open', '');
      expect(key('keydown').defaultPrevented).toBe(false);
      expect(session.playing()).toBe(false);
      dialog.remove();
      key('keydown', {}, checkbox); // a focused checkbox is not a text field
      expect(session.playing()).toBe(true);
    } finally {
      input.remove();
      checkbox.remove();
      dialog.remove();
    }
  });

  it('the edit bar shows only while editing; «Готово» leaves editing', async () => {
    load();
    const edit = TestBed.inject(EditSession);
    edit.setEditing(true);
    await f.whenStable();
    expect(el.querySelector('app-edit-bar')).not.toBeNull();
    button('Готово').click();
    await f.whenStable();
    expect(edit.editing()).toBe(false);
    expect(el.querySelector('app-edit-bar')).toBeNull();
  });

  it('the «Скан» panel follows ScanLink.open', async () => {
    load();
    TestBed.inject(ScanLink).open.set(true);
    await f.whenStable();
    expect(el.querySelector('app-scan-viewer')).not.toBeNull();
    TestBed.inject(ScanLink).open.set(false);
    await f.whenStable();
    expect(el.querySelector('app-scan-viewer')).toBeNull();
  });
});
