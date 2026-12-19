import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MY_BANDURA, tunerTargets } from '../../../../core/instrument';
import type { TunerReading } from '../../../../core/tuner';
import { startErrorText } from '../../../recording/names';
import { PlayerSession } from '../../../session/player-session';
import { otherBandura } from '../../../testing/banduras';
import { concat, fakeTunerIo, pluck, RATE, silence } from '../../../testing/tuner-io';
import { SilentTransport } from '../../../transport/silent-transport';
import { TRANSPORT } from '../../../transport/transport.token';
import { HEARING_DB, LOST_TEXT, SILENT_DB, TunerListener } from './tuner-listener';
import { REAL_TUNER_IO, TUNER_IO } from './tuner-io';

const targets = tunerTargets(MY_BANDURA);
const hz = (order: number) => targets[order - 1].targetHz;
/** Lets pending promise chains run. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

describe('TunerListener', () => {
  let fake: ReturnType<typeof fakeTunerIo>;
  let env: EnvironmentInjector;
  let listener: TunerListener;

  const setup = (bandura = true) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: TUNER_IO, useValue: fake.io },
      ],
    });
    env = createEnvironmentInjector([TunerListener], TestBed.inject(EnvironmentInjector));
    listener = env.get(TunerListener);
    if (bandura) listener.setBandura(MY_BANDURA);
    return listener;
  };
  /** Starts and returns the session. */
  const listen = async () => {
    await listener.start();
    expect(listener.phase()).toBe('listening');
    return fake.sessions.at(-1)!;
  };
  /** Plays `x` into the live session; the reading after every chunk. */
  const play = (x: Float32Array) => {
    const log: (TunerReading | null)[] = [];
    fake.sessions.at(-1)!.play(x, () => log.push(listener.reading()));
    return log;
  };

  beforeEach(() => {
    fake = fakeTunerIo();
  });
  afterEach(() => {
    if (env && !env.destroyed) env.destroy();
  });

  it('the app default is core/recording', () => {
    expect(TestBed.inject(TUNER_IO)).toBe(REAL_TUNER_IO);
  });

  it('nothing opens before start(); the device list is read (no labels yet)', async () => {
    setup();
    listener.setMode({ kind: 'manual', order: 5 });
    listener.setDevice('cam');
    await settle();
    expect(fake.io.startListening).not.toHaveBeenCalled();
    expect(listener.phase()).toBe('idle');
    expect(listener.devices().map((d) => d.label)).toEqual(['', '']);
    expect(listener.targets()).toEqual(targets);
    expect(listener.level()).toBe(SILENT_DB);
    expect(listener.hearing()).toBe(false);
  });

  it('start(): playback paused, starting → listening on the chosen device; the device list is read again (labels)', async () => {
    setup();
    const pause = vi.spyOn(TestBed.inject(PlayerSession), 'pause');
    listener.setDevice('usb');
    const started = listener.start();
    expect(pause).toHaveBeenCalled();
    expect(listener.phase()).toBe('starting');
    await started;
    await settle();
    expect(listener.phase()).toBe('listening');
    expect(fake.sessions[0].deviceId).toBe('usb');
    expect(fake.io.listInputs).toHaveBeenCalledTimes(2);
    expect(listener.devices().map((d) => d.label)).toEqual(['Мікрофон (USB Audio)', 'Камера']);
    await listener.start(); // already listening: no second session
    expect(fake.sessions).toHaveLength(1);
  });

  it('start() before any bandura does nothing', async () => {
    setup(false);
    await listener.start();
    expect(fake.io.startListening).not.toHaveBeenCalled();
    expect(listener.phase()).toBe('idle');
  });

  it('reading is set per chunk: «Авто» locks the plucked string; level / hearing follow; after the fade it is held (core T11)', async () => {
    setup();
    await listen();
    play(silence(0.2));
    expect(listener.reading()).toBeNull();
    expect(listener.level()).toBeLessThan(HEARING_DB);
    expect(listener.hearing()).toBe(false);

    const log = play(pluck(hz(9), 1, { decay: 0.15 }));
    const shown = log.filter((r): r is TunerReading => r !== null && !r.held);
    expect(shown.length).toBeGreaterThan(5);
    expect(new Set(shown.map((r) => r.cents)).size).toBeGreaterThan(5); // not throttled: a new value per chunk
    expect(shown.every((r) => r.order === 9)).toBe(true);
    expect(Math.abs(shown.at(-1)!.cents)).toBeLessThan(3);
    expect(shown[0].targetHz).toBe(hz(9));

    play(pluck(hz(9), 0.05, { decay: 0.15 }));
    expect(listener.hearing()).toBe(true);
    play(silence(1));
    expect(listener.reading()).toMatchObject({ order: 9, held: true });
    expect(listener.hearing()).toBe(false);
  });

  it('stop(): the microphone is released, reading and level cleared; chunks no longer arrive', async () => {
    setup();
    const session = await listen();
    play(concat(silence(0.2), pluck(hz(11), 0.5)));
    expect(listener.reading()).not.toBeNull();
    listener.stop();
    expect(session.stopped).toBe(true);
    expect(listener.phase()).toBe('idle');
    expect(listener.reading()).toBeNull();
    expect(listener.level()).toBe(SILENT_DB);
  });

  it('destroy (route left) releases the microphone', async () => {
    setup();
    const session = await listen();
    env.destroy();
    expect(session.stopped).toBe(true);
  });

  it('suspend (wizard open): stops; start() refused while on; it stays stopped after off; start() works again', async () => {
    setup();
    const session = await listen();
    listener.suspend(true);
    expect(session.stopped).toBe(true);
    expect(listener.phase()).toBe('idle');
    await listener.start();
    expect(fake.sessions).toHaveLength(1);
    listener.suspend(false);
    await settle();
    expect(listener.phase()).toBe('idle');
    expect(fake.sessions).toHaveLength(1);
    await listen();
    expect(fake.sessions).toHaveLength(2);
  });

  describe('generation guard: a start that resolves late is released at once', () => {
    const pending = async () => {
      setup();
      const open = fake.hold();
      const started = listener.start();
      expect(listener.phase()).toBe('starting');
      return { open, started };
    };

    it('destroy during starting', async () => {
      const { open, started } = await pending();
      env.destroy();
      open();
      await started;
      expect(fake.sessions[0].stopped).toBe(true);
    });

    it('suspend during starting', async () => {
      const { open, started } = await pending();
      listener.suspend(true);
      open();
      await started;
      expect(fake.sessions[0].stopped).toBe(true);
      expect(listener.phase()).toBe('idle');
    });

    it('stop during starting', async () => {
      const { open, started } = await pending();
      listener.stop();
      expect(listener.phase()).toBe('idle');
      open();
      await started;
      expect(fake.sessions[0].stopped).toBe(true);
      expect(listener.phase()).toBe('idle');
      expect(listener.reading()).toBeNull();
    });

    it('device change during starting: the first session released, listening on the new device', async () => {
      const { open, started } = await pending();
      listener.setDevice('cam');
      open();
      await started;
      await settle();
      expect(fake.sessions).toHaveLength(2);
      expect(fake.sessions.find((s) => s.deviceId !== 'cam')).toMatchObject({ deviceId: undefined, stopped: true });
      expect(fake.sessions.find((s) => s.deviceId === 'cam')).toMatchObject({ deviceId: 'cam', stopped: false });
      expect(listener.phase()).toBe('listening');
    });

    it('a start error after stop is not shown', async () => {
      const { open, started } = await pending();
      fake.state.fail = 'permission';
      listener.stop();
      open();
      await started;
      expect(listener.error()).toBeNull();
      expect(listener.phase()).toBe('idle');
    });
  });

  it('device lost: stopped + «Мікрофон відключено.»; the next start clears it', async () => {
    setup();
    const session = await listen();
    session.lose();
    expect(session.stopped).toBe(true);
    expect(listener.phase()).toBe('idle');
    expect(listener.error()).toBe(LOST_TEXT);
    await listen();
    expect(listener.error()).toBeNull();
  });

  it('a lost signal from an older session is ignored', async () => {
    setup();
    const old = await listen();
    listener.stop();
    await listen();
    old.stopped = false; // the real session never fires after stop(); the guard holds anyway
    old.lose();
    expect(listener.phase()).toBe('listening');
    expect(listener.error()).toBeNull();
  });

  it.each(['permission', 'no-device'] as const)('start error %s → its text, idle', async (kind) => {
    setup();
    fake.state.fail = kind;
    await listener.start();
    expect(listener.error()).toBe(startErrorText(kind));
    expect(listener.phase()).toBe('idle');
  });

  it('an unknown start error → the generic text', async () => {
    setup();
    fake.state.failWith = new Error('boom');
    await listener.start();
    expect(listener.error()).toBe(startErrorText('other'));
  });

  it('T16: a device change while listening restarts on the new device; the same id changes nothing', async () => {
    setup();
    const pause = vi.spyOn(TestBed.inject(PlayerSession), 'pause');
    const first = await listen();
    listener.setDevice('');
    expect(fake.sessions).toHaveLength(1);
    listener.setDevice('cam');
    await settle();
    expect(first.stopped).toBe(true);
    expect(fake.sessions).toHaveLength(2);
    expect(fake.sessions[1].deviceId).toBe('cam');
    expect(listener.phase()).toBe('listening');
    expect(listener.deviceId()).toBe('cam');
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it('«Вручну»: readings aim at the chosen string; invalid strings are ignored; «Авто» again names the plucked one', async () => {
    setup();
    await listen();
    listener.setMode({ kind: 'manual', order: 12 });
    listener.setMode({ kind: 'manual', order: 0 });
    listener.setMode({ kind: 'manual', order: 22 });
    expect(listener.mode()).toEqual({ kind: 'manual', order: 12 });
    play(concat(silence(0.2), pluck(hz(11), 0.8)));
    const r = listener.reading()!;
    expect(r.order).toBe(12);
    expect(r.targetHz).toBe(hz(12));
    expect(r.cents).toBeCloseTo(1200 * Math.log2(hz(11) / hz(12)), 0);

    listener.setMode({ kind: 'auto' });
    expect(listener.reading()).toBeNull();
    play(concat(silence(0.3), pluck(hz(11), 0.8, { seed: 4 })));
    expect(listener.reading()!.order).toBe(11);
  });

  it('T18: another bandura switches the targets at once; mode and the manual string are kept; the same one changes nothing', async () => {
    setup();
    await listen();
    listener.setMode({ kind: 'manual', order: 9 });
    play(concat(silence(0.2), pluck(hz(9), 0.8)));
    expect(Math.abs(listener.reading()!.cents)).toBeLessThan(3);

    listener.setBandura({ ...MY_BANDURA });
    expect(listener.reading()).not.toBeNull(); // same targets: nothing restarts

    const other = otherBandura();
    listener.setBandura(other);
    expect(listener.reading()).toBeNull();
    expect(listener.mode()).toEqual({ kind: 'manual', order: 9 });
    expect(listener.targets()).toEqual(tunerTargets(other));
    const otherHz = listener.targets()[8].targetHz;
    expect(otherHz).not.toBeCloseTo(hz(9), 1);

    play(concat(silence(0.3), pluck(hz(9), 0.8, { seed: 5 })));
    const r = listener.reading()!;
    expect(r).toMatchObject({ order: 9, targetHz: otherHz });
    expect(r.cents).toBeCloseTo(1200 * Math.log2(hz(9) / otherHz), 0);
    expect(fake.sessions).toHaveLength(1); // the microphone kept running
  });

  it('a chunk from a session that was replaced is ignored', async () => {
    setup();
    await listen();
    listener.setDevice('cam');
    await settle();
    const [old] = fake.sessions;
    old.stopped = false; // pretend a chunk was already queued
    old.play(concat(silence(0.2), pluck(hz(9), 0.5)));
    expect(listener.reading()).toBeNull();
    expect(listener.level()).toBe(SILENT_DB);
  });

  it(`HEARING_DB is the estimator's gate (−60 dBFS)`, () => {
    expect(HEARING_DB).toBeCloseTo(-60, 6);
    expect(RATE).toBe(48000);
  });
});
