import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MY_BANDURA, tunerTargets } from '../../../../core/instrument';
import { hzLabel } from '../wording';
import { otherBandura } from '../../../testing/banduras';
import { concat, fakeTunerIo, pluck, silence } from '../../../testing/tuner-io';
import { SilentTransport } from '../../../transport/silent-transport';
import { TRANSPORT } from '../../../transport/transport.token';
import { LOST_TEXT } from './tuner-listener';
import { TUNER_IO } from './tuner-io';
import { Tuner } from './tuner';

const hz = (order: number, cents = 0) => tunerTargets(MY_BANDURA)[order - 1].targetHz * 2 ** (cents / 1200);

describe('Tuner (card)', () => {
  let fake: ReturnType<typeof fakeTunerIo>;
  let f: ComponentFixture<Tuner>;
  let el: HTMLElement;

  const settle = async () => {
    await new Promise((r) => setTimeout(r, 0));
    await f.whenStable();
  };
  const text = (sel: string) => el.querySelector(sel)?.textContent?.trim();
  const button = (label: string) => {
    const b = [...el.querySelectorAll('button')].find((x) => x.textContent?.trim() === label);
    if (!b) throw new Error(`no button «${label}»`);
    return b;
  };
  const pick = (n: number) => [...el.querySelectorAll<HTMLButtonElement>('.pick button')][n - 1];
  const pressed = () => [...el.querySelectorAll('.pick button')].flatMap((b, i) => (b.getAttribute('aria-pressed') === 'true' ? [i + 1] : []));
  const listen = async () => {
    button('Слухати').click();
    await settle();
    return fake.sessions.at(-1)!;
  };
  const play = async (x: Float32Array) => {
    fake.sessions.at(-1)!.play(x);
    await settle();
  };
  const needle = () => el.querySelector<SVGGElement>('.needle');

  beforeEach(async () => {
    fake = fakeTunerIo();
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: TUNER_IO, useValue: fake.io },
      ],
    });
    f = TestBed.createComponent(Tuner);
    f.componentRef.setInput('bandura', MY_BANDURA);
    el = f.nativeElement;
    await settle();
  });

  it('idle: «Слухати», «—» everywhere, no needle, dim recalibration line, nothing opened', () => {
    expect(button('Слухати')).toBeTruthy();
    expect(text('.big')).toBe('—');
    expect(text('.cents')).toBe('—');
    expect(needle()).toBeNull();
    expect(text('.recal')).toBe('Після підстроювання перекалібруйте бандуру');
    expect(button('Авто').getAttribute('aria-pressed')).toBe('true');
    expect(text('.row .dim')).toBe('найближча струна');
    expect(pressed()).toEqual([]);
    expect(el.querySelectorAll('.pick button').length).toBe(21);
    expect(fake.io.startListening).not.toHaveBeenCalled();
    expect(el.querySelector('.gauge')?.getAttribute('aria-label')).toBe('Відхилення: —');
  });

  it('microphone select: system default first, then the devices; a change reaches the listener', async () => {
    const options = [...el.querySelectorAll('option')].map((o) => o.textContent?.trim());
    expect(options).toEqual(['Типовий пристрій', 'Мікрофон 1', 'Мікрофон 2']);
    const select = el.querySelector('select')!;
    select.value = 'cam';
    select.dispatchEvent(new Event('change'));
    await settle();
    await listen();
    expect(fake.sessions.at(-1)!.deviceId).toBe('cam');
  });

  it('«Слухати» ↔ «Зупинити»; the level hint: «Тихо» then «Чую…»', async () => {
    const session = await listen();
    expect(button('Зупинити')).toBeTruthy();
    expect(text('.sounds')).toBe('Тихо');
    session.play(silence(0.3));
    await settle();
    expect(text('.sounds')).toBe('Тихо');
    session.play(silence(0.3).map((v) => v * 40)); // ≈ −43 dBFS noise: heard, not a string
    await settle();
    expect(text('.sounds')).toBe('Чую…');
    button('Зупинити').click();
    await settle();
    expect(session.stopped).toBe(true);
    expect(button('Слухати')).toBeTruthy();
    expect(text('.cents')).toBe('—');
  });

  it('a plucked string in tune: name, «звучить», comma numbers, bold cents, centred needle, locked string pressed', async () => {
    await listen();
    await play(pluck(hz(11), 0.8));
    expect(text('.name-line')).toBe('струна 11');
    expect(text('.big')).toBe('ля');
    expect(text('.sounds')).toBe('звучить фа♯4');
    expect(text('.cents')).toMatch(/^[−+]?0,\d цент$/);
    expect(el.querySelector('.cents')!.classList.contains('in-tune')).toBe(true);
    expect(text('.cents + .dim')).toMatch(new RegExp(`^${hzLabel(hz(11)).slice(0, 3)},\\d Гц · ціль фа♯4 = ${hzLabel(hz(11))} Гц$`));
    expect(pressed()).toEqual([11]);
    expect(button('Авто').getAttribute('aria-pressed')).toBe('true');
    expect(needle()).not.toBeNull();
    expect(el.querySelector('.reading')!.classList.contains('held')).toBe(false);
  });

  it('flat by ~20 c: «−», real minus and comma, not bold, needle turned left', async () => {
    await listen();
    await play(pluck(hz(11, -20), 0.8));
    expect(text('.cents')).toMatch(/^−\d\d,\d цент$/);
    expect(el.querySelector('.cents')!.classList.contains('in-tune')).toBe(false);
    expect(needle()!.style.transform).toMatch(/^rotate\(-\d/);
    expect(el.querySelector('.gauge')!.getAttribute('aria-label')).toContain('−');
  });

  it('beyond ±50 c the needle is pinned at 90° and the number stays real', async () => {
    await listen();
    await play(pluck(hz(10, 80), 0.8));
    expect(text('.cents')).toMatch(/^\+(7|8|9)\d,\d цент$/);
    expect(needle()!.style.transform).toBe('rotate(90deg)');
  });

  it('a faded string is held: the readings are dimmed, the numbers stay', async () => {
    await listen();
    await play(concat(pluck(hz(11), 0.6), silence(1.5)));
    const cents = text('.cents');
    expect(cents).not.toBe('—');
    expect(el.querySelector('.reading')!.classList.contains('held')).toBe(true);
    expect(text('.cents')).toBe(cents);
  });

  it('«Вручну»: starts on the locked string; a click on any number is manual on it, even the locked one (T26)', async () => {
    await listen();
    await play(pluck(hz(11), 0.8));
    button('Вручну').click();
    await settle();
    expect(button('Вручну').getAttribute('aria-pressed')).toBe('true');
    expect(pressed()).toEqual([11]);
    expect(el.querySelector('.row .dim')).toBeNull();
    pick(5).click();
    await settle();
    expect(pressed()).toEqual([5]);
    expect(text('.cents')).toBe('—'); // manual, nothing within ±600 c / reading restarted
    expect(text('.big')).toBe('—');
    button('Авто').click();
    await settle();
    expect(button('Авто').getAttribute('aria-pressed')).toBe('true');
    expect(pressed()).toEqual([]);
    pick(11).click();
    await settle();
    expect(button('Вручну').getAttribute('aria-pressed')).toBe('true');
    expect(pressed()).toEqual([11]);
  });

  it('«Вручну» with no reading starts on string 1', async () => {
    button('Вручну').click();
    await settle();
    expect(pressed()).toEqual([1]);
    expect(text('.cents')).toBe('—');
  });

  it('a start error is shown inside the card; a lost device too', async () => {
    fake.state.fail = 'permission';
    button('Слухати').click();
    await settle();
    expect(text('.error')).toBeTruthy();
    expect(button('Слухати')).toBeTruthy();
    fake.state.fail = null;
    const session = await listen();
    expect(el.querySelector('.error')).toBeNull();
    session.lose();
    await settle();
    expect(text('.error')).toBe(LOST_TEXT);
  });

  it('another viewed bandura: targets change at once', async () => {
    const other = otherBandura();
    const before = text('.big');
    f.componentRef.setInput('bandura', other);
    await settle();
    await listen();
    await play(pluck(tunerTargets(other)[0].targetHz, 0.8));
    expect(text('.name-line')).toBe('струна 1');
    expect(text('.big')).toBe(other.strings[0].name);
    expect(before).toBe('—');
  });

  it('suspended (the wizard is open) stops the microphone and refuses «Слухати»', async () => {
    const session = await listen();
    f.componentRef.setInput('suspended', true);
    await settle();
    expect(session.stopped).toBe(true);
    expect(button('Слухати')).toBeTruthy();
    button('Слухати').click();
    await settle();
    expect(fake.sessions.length).toBe(1);
    f.componentRef.setInput('suspended', false);
    await settle();
    expect(fake.sessions.length).toBe(1); // does not restart by itself (T15)
  });

  it('destroying the card releases the microphone', async () => {
    const session = await listen();
    f.destroy();
    expect(session.stopped).toBe(true);
  });
});
