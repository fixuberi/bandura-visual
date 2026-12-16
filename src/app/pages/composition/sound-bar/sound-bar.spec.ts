import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { fixture } from '../../../../core/fixtures/load';
import { importMusicXml } from '../../../../core/score';
import { PlayerSession } from '../../../session/player-session';
import { SilentTransport } from '../../../transport/silent-transport';
import { TRANSPORT } from '../../../transport/transport.token';
import { SoundBar } from './sound-bar';

describe('SoundBar', () => {
  let f: ComponentFixture<SoundBar>;
  let el: HTMLElement;
  let session: PlayerSession;

  const field = (text: string) => {
    const label = [...el.querySelectorAll('label')].find((l) => l.textContent?.trim().startsWith(text));
    return label?.querySelector('input') ?? null;
  };
  const slide = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [{ provide: TRANSPORT, useValue: new SilentTransport(() => 0) }] });
    session = TestBed.inject(PlayerSession);
    f = TestBed.createComponent(SoundBar);
    el = f.nativeElement;
    await f.whenStable();
  });

  it('tempo, metronome and latency call PlayerSession and show the new values', async () => {
    slide(field('Темп')!, '75');
    field('Метроном')!.click();
    slide(field('Затримка звуку')!, '-120');
    await f.whenStable();
    expect(session.playback()).toMatchObject({ tempoFactor: 0.75, metronome: true, latencyCalibrationMs: -120 });
    expect([...el.querySelectorAll('output')].map((o) => o.textContent?.trim())).toEqual(['75 %', '-120 мс']);
  });

  it('voice and its volume only when the score has a melody', async () => {
    expect(field('Голос')).toBeNull();
    session.load('Пісня', importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')));
    await f.whenStable();
    const voice = field('Голос')!;
    expect(voice.checked).toBe(true);
    const setVolume = vi.spyOn(session, 'setVoiceVolume');
    slide(field('Гучність голосу')!, '50');
    expect(setVolume).toHaveBeenCalledWith(0.5);
    voice.click();
    await f.whenStable();
    expect(session.playback().voice).toBe(false);
    expect(field('Гучність голосу')!.disabled).toBe(true);
  });
});
