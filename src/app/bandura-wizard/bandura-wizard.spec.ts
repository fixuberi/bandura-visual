import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { RECORDINGS_DIR, repoFile } from '../../core/fixtures/load';
import { equalTemperedHz, MY_BANDURA, referenceHz, suggestNotes, type InstrumentDef } from '../../core/instrument';
import { openLibrary, type Library } from '../../core/library';
import type { CalibrationResult, StringMeasurement, StringTake } from '../../core/recognition/recording';
import { decodeWav, type InputDevice, type Recording, type RecordingSession } from '../../core/recording';
import { InstrumentSession } from '../instrument/instrument-session';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import type { Take } from '../transcription/audio-file';
import { RecordingRecognizer } from '../transcription/recording-recognizer';
import { SilentTransport } from '../transport/silent-transport';
import { TRANSPORT } from '../transport/transport.token';
import { Confirm } from '../ui/confirm/confirm';
import { BanduraWizard } from './bandura-wizard';
import { REAL_WIZARD_IO, WIZARD_IO, type WizardIo } from './wizard-io';

const T = MY_BANDURA.transposition;
const NOTES = MY_BANDURA.strings.map((s) => s.writtenMidi);
const RATE = 48000;
const detune = (hz: number, cents: number) => hz * 2 ** (cents / 1200);
const ok = (hz: number): StringMeasurement => ({ kind: 'ok', onset: 0.5, hz, template: [1, 0], grid: { hzStart: 0, hzStep: 1 }, sampleRate: RATE });

/** A microphone take driven by the (faked) clock: `peakAt(t)` = what `level()` reports t seconds in. */
class FakeSession implements RecordingSession {
  readonly info = { sampleRate: RATE, deviceLabel: 'Мікрофон (USB Audio)', echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  readonly t0 = Date.now();
  cancelled = false;
  stoppedAt: number | null = null;
  constructor(
    private readonly peakAt: (t: number) => number,
    readonly deviceId: string | undefined,
  ) {}
  level() {
    return { peak: this.peakAt(this.elapsed()), clipped: false };
  }
  elapsed() {
    return (Date.now() - this.t0) / 1000;
  }
  stop(): Promise<Recording> {
    this.stoppedAt = this.elapsed();
    const samples = new Float32Array(Math.round(this.stoppedAt * RATE));
    return Promise.resolve({ sampleRate: RATE, samples, duration: this.stoppedAt });
  }
  cancel() {
    this.cancelled = true;
  }
}

/** A pluck at 1 s, ringing after it. */
const PLUCK_AT_1 = (t: number): number => (t >= 1 && t < 1.1 ? 0.5 : t >= 1.1 ? 0.1 : 0.002);
const SILENT = (): number => 0.002;

/**
 * The wizard's outside world for specs: a fake microphone (labels appear after the first start, as after permission)
 * and, unless a spec keeps the real one, a fake DSP: a take measures `queue.shift()` or, by default, its prior −31
 * cents (so the suggestions are the «Моя бандура» notes); a 1 → 21 take gives each string its reference × `fillRatio`.
 */
function fakeIo() {
  const sessions: FakeSession[] = [];
  const queue: StringTake[] = [];
  const state: { peakAt: (t: number) => number; permission: boolean; fillRatio: number } = { peakAt: PLUCK_AT_1, permission: false, fillRatio: 2 ** (-5 / 1200) };
  const io: WizardIo = {
    listInputs: vi.fn(async (): Promise<InputDevice[]> => [
      { deviceId: 'usb', label: state.permission ? 'Мікрофон (USB Audio)' : '' },
      { deviceId: 'cam', label: state.permission ? 'Камера' : '' },
    ]),
    startRecording: vi.fn(async (o: { deviceId?: string }) => {
      state.permission = true;
      const s = new FakeSession(state.peakAt, o.deviceId);
      sessions.push(s);
      return s;
    }),
    measureString: vi.fn(async (_samples: Float32Array, _rate: number, priorHz: number) => queue.shift() ?? ok(detune(priorHz, -31))),
    calibrate: vi.fn(async (_samples: Float32Array, _rate: number, def: InstrumentDef) => ({
      result: { strings: [], problems: [], calibration: null } as CalibrationResult,
      strings: [...def.strings].sort((a, b) => a.order - b.order).map((s) => ok(s.referenceHz * state.fillRatio)),
    })),
  };
  return { io, sessions, queue, state };
}

const realTake = (name: string): Take => {
  const r = decodeWav(repoFile(`${RECORDINGS_DIR}/${name}.wav`));
  return { samples: r.samples, sampleRate: r.sampleRate, duration: r.duration, fileName: `${name}.wav` };
};
const smallTake = (fileName = 'strings.wav'): Take => ({ samples: new Float32Array(RATE), sampleRate: RATE, duration: 1, fileName });
/** Lets pending promise chains run (setTimeout is not faked). */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

describe('BanduraWizard', () => {
  let library: Library;
  let fake: ReturnType<typeof fakeIo>;
  let env: EnvironmentInjector;
  let wizard: BanduraWizard;

  const setup = (io: Partial<WizardIo> = {}) => {
    TestBed.configureTestingModule({
      providers: [
        { provide: TRANSPORT, useValue: new SilentTransport(() => 0) },
        { provide: LIBRARY, useValue: library },
        { provide: WIZARD_IO, useValue: { ...fake.io, ...io } },
      ],
    });
    env = createEnvironmentInjector([BanduraWizard], TestBed.inject(EnvironmentInjector));
    wizard = env.get(BanduraWizard);
    return wizard;
  };
  /** Opens a new bandura and goes to step 2. */
  const toStep2 = async () => {
    await wizard.open({ kind: 'new' });
    wizard.next();
    expect(wizard.step()).toBe(2);
  };
  /** Records the selected row: start, 3 s of (faked) time, measured. */
  const recordRow = async (seconds = 3) => {
    await wizard.record();
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    await settle();
  };
  const answer = async (ok: boolean) => {
    await settle();
    const confirm = TestBed.inject(Confirm);
    expect(confirm.request()).not.toBeNull();
    confirm.answer(ok);
  };

  beforeEach(() => {
    library = openLibrary({ indexedDB: new IDBFactory(), IDBKeyRange });
    fake = fakeIo();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    if (!env.destroyed) env.destroy();
    library.close();
  });

  it('new: «Бандура N», T −3, step 1; «Далі» needs a name; the mic is not opened on step 1', async () => {
    setup();
    await wizard.open({ kind: 'new' });
    expect(wizard.mode()).toEqual({ kind: 'new' });
    expect(wizard.name()).toBe('Бандура 2');
    expect(wizard.transposition()).toBe(-3);
    expect(wizard.cancellable()).toBe(true);
    wizard.setName('   ');
    expect(wizard.canNext()).toBe(false);
    wizard.setName('Нова');
    wizard.setTransposition(-20);
    expect(wizard.transposition()).toBe(-12);
    wizard.setTransposition(-3);
    wizard.next();
    expect(wizard.step()).toBe(2);
    expect(fake.io.startRecording).not.toHaveBeenCalled();
    expect(wizard.canNext()).toBe(false); // nothing measured
  });

  it('W5 empty library: «Моя бандура», cannot be cancelled', async () => {
    setup();
    await wizard.open({ kind: 'empty' });
    expect(wizard.name()).toBe('Моя бандура');
    expect(wizard.cancellable()).toBe(false);
    expect(await wizard.confirmClose()).toBe(false);
  });

  it('a take: playback paused, «Вмикаю» → «Щипніть» → «Слухаю» → measured 1.6 s after the pluck; the next row is selected (no auto-start)', async () => {
    setup();
    const pause = vi.spyOn(TestBed.inject(PlayerSession), 'pause');
    await toStep2();
    const started = wizard.record();
    expect(wizard.phase()).toEqual({ kind: 'starting', order: 1 });
    expect(wizard.rows()[0].state).toBe('measuring');
    expect(pause).toHaveBeenCalled();
    await started;
    expect(wizard.phase()).toEqual({ kind: 'pluck', order: 1 });
    await vi.advanceTimersByTimeAsync(1100);
    expect(wizard.phase()).toEqual({ kind: 'listening', order: 1 });
    await vi.advanceTimersByTimeAsync(1400);
    expect(fake.sessions[0].stoppedAt).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await settle();
    expect(fake.sessions[0].stoppedAt).toBeCloseTo(2.6, 1);
    expect(fake.io.measureString).toHaveBeenCalledWith(expect.any(Float32Array), RATE, equalTemperedHz(NOTES[0], T), 600);
    expect(wizard.phase()).toEqual({ kind: 'idle' });
    expect(wizard.rows()[0]).toMatchObject({ state: 'ok', note: NOTES[0], noteSource: 'suggested' });
    expect(wizard.measured()).toBe(1);
    expect(wizard.selected()).toBe(2);
    expect(fake.sessions).toHaveLength(1);
  });

  it('W14: no pluck in 6 s → the take stops, «Не почув щипка» (real measure-string job); the row stays selected', async () => {
    fake.state.peakAt = SILENT;
    setup({ measureString: REAL_WIZARD_IO.measureString });
    await toStep2();
    wizard.select(4);
    await wizard.record();
    await vi.advanceTimersByTimeAsync(5900);
    expect(fake.sessions[0].stoppedAt).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    await vi.waitFor(() => expect(wizard.phase().kind).toBe('idle'));
    expect(fake.sessions[0].stoppedAt).toBeCloseTo(6, 1);
    expect(wizard.rows()[3]).toMatchObject({ state: 'no-pluck', hz: null });
    expect(wizard.selected()).toBe(4);
    expect(wizard.measured()).toBe(0);
  });

  it('X2: two plucks → «Два щипки»; counts as not measured, stays selected', async () => {
    setup();
    await toStep2();
    fake.queue.push({ kind: 'two-plucks' });
    await recordRow();
    expect(wizard.rows()[0].state).toBe('two-plucks');
    expect(wizard.selected()).toBe(1);
    expect(wizard.measured()).toBe(0);
  });

  it('«Зупинити» ends the take at once and measures it', async () => {
    setup();
    await toStep2();
    await wizard.record();
    await vi.advanceTimersByTimeAsync(500);
    wizard.stop();
    await settle();
    expect(fake.sessions[0].stoppedAt).toBeCloseTo(0.5, 1);
    expect(fake.io.measureString).toHaveBeenCalledTimes(1);
  });

  it('re-recording one row changes only that row', async () => {
    setup();
    await toStep2();
    for (let i = 0; i < 3; i++) await recordRow();
    expect(wizard.selected()).toBe(4);
    const before = wizard.rows();
    wizard.select(2);
    fake.queue.push(ok(detune(equalTemperedHz(NOTES[1], T), -10)));
    await recordRow();
    const after = wizard.rows();
    expect(after[1].hz).toBeCloseTo(detune(equalTemperedHz(NOTES[1], T), -10), 9);
    expect(after[0].hz).toBe(before[0].hz);
    expect(after[2].hz).toBe(before[2].hz);
    expect(after.slice(3).every((r) => r.state === 'unrecorded')).toBe(true);
    expect(wizard.measured()).toBe(3);
    expect(wizard.selected()).toBe(4);
  });

  it('X6: the device locks with the first take; the list is read again (labels after permission); «Почати спочатку» unlocks and keeps name, T, hand-set notes', async () => {
    setup();
    await toStep2();
    expect(wizard.devices().map((d) => d.label)).toEqual(['', '']);
    wizard.setDevice('cam');
    wizard.setNote(5, NOTES[4] + 1);
    await recordRow();
    expect(fake.io.startRecording).toHaveBeenCalledWith(expect.objectContaining({ deviceId: 'cam' }));
    expect(wizard.deviceLocked()).toBe(true);
    expect(wizard.devices().map((d) => d.label)).toEqual(['Мікрофон (USB Audio)', 'Камера']);
    wizard.setDevice('usb');
    expect(wizard.deviceId()).toBe('cam');

    const no = wizard.restart();
    await answer(false);
    expect(await no).toBe(false);
    expect(wizard.measured()).toBe(1);

    const yes = wizard.restart();
    await answer(true);
    expect(await yes).toBe(true);
    expect(wizard.step()).toBe(1);
    expect(wizard.deviceLocked()).toBe(false);
    expect(wizard.measured()).toBe(0);
    expect(wizard.rows().every((r) => r.state === 'unrecorded')).toBe(true);
    expect(wizard.rows()[4]).toMatchObject({ note: NOTES[4] + 1, noteSource: 'manual' });
    expect(wizard.name()).toBe('Бандура 2');
    wizard.setDevice('usb');
    expect(wizard.deviceId()).toBe('usb');
  });

  it('X6: destroying the wizard (dialog closed, route left) releases the microphone mid-take', async () => {
    setup();
    await toStep2();
    await wizard.record();
    await vi.advanceTimersByTimeAsync(300);
    const session = fake.sessions[0];
    const level = vi.spyOn(session, 'level');
    env.destroy();
    expect(session.cancelled).toBe(true);
    await vi.advanceTimersByTimeAsync(3000);
    expect(level).not.toHaveBeenCalled();
    expect(session.stoppedAt).toBeNull();
  });

  it('X6: a mic that opens after the dialog closed is released at once', async () => {
    setup();
    await toStep2();
    const started = wizard.record();
    wizard.release();
    await started;
    expect(fake.sessions[0].cancelled).toBe(true);
    expect(wizard.phase()).toEqual({ kind: 'idle' });
    expect(wizard.deviceLocked()).toBe(false);
  });

  it('X7: a transposition change of ≥ 7 semitones marks the takes; back to the old T unmarks them', async () => {
    setup();
    await toStep2();
    await recordRow();
    await recordRow();
    wizard.back();
    wizard.setTransposition(T + 7);
    expect(wizard.rows().slice(0, 2).map((r) => r.state)).toEqual(['transposition-changed', 'transposition-changed']);
    expect(wizard.measured()).toBe(0);
    wizard.setTransposition(T + 6);
    expect(wizard.measured()).toBe(2);
    expect(wizard.rows()[0].note).toBe(NOTES[0] - 6);
  });

  it('W9 fill + W8: «Далі» once 21 rows are measured; «Зберегти» disabled while checkNotes has a problem', async () => {
    setup();
    await toStep2();
    fake.state.fillRatio = 2 ** (-31 / 1200);
    const lastTake = TestBed.inject(RecordingRecognizer).lastTake;
    lastTake.set(smallTake('запис 1.wav'));
    expect(wizard.lastTakeName()).toBe('запис 1.wav');
    await wizard.fillFromLastTake();
    expect(wizard.fillReport()).toEqual({ source: 'запис 1.wav', measured: 21, problems: [] });
    expect(wizard.canNext()).toBe(true);
    wizard.next();
    expect(wizard.step()).toBe(3);
    expect(wizard.canSave()).toBe(true);
    wizard.setNote(8, NOTES[6]);
    expect(wizard.problems()).toHaveLength(1);
    expect(wizard.rows().filter((r) => r.problem).map((r) => r.order)).toEqual([7, 8]);
    expect(wizard.canSave()).toBe(false);
    expect(await wizard.save()).toBeNull();
    wizard.setNote(8, null);
    expect(wizard.canSave()).toBe(true);
  });

  it('fill asks before replacing measured rows; «no» keeps them', async () => {
    setup();
    await toStep2();
    await recordRow();
    TestBed.inject(RecordingRecognizer).lastTake.set(smallTake());
    const job = wizard.fillFromLastTake();
    await answer(false);
    await job;
    expect(fake.io.calibrate).not.toHaveBeenCalled();
    expect(wizard.measured()).toBe(1);
  });

  it('W15: closing asks only with measured strings, and releases the mic', async () => {
    setup();
    await toStep2();
    expect(await wizard.confirmClose()).toBe(true);
    await recordRow();
    const close = wizard.confirmClose();
    await settle();
    expect(TestBed.inject(Confirm).request()).toMatchObject({ title: 'Закрити майстер?', detail: 'Виміряне буде втрачено (1 струна).' });
    TestBed.inject(Confirm).answer(true);
    expect(await close).toBe(true);
  });

  it('recalibration (W4, W10): all rows unrecorded; save keeps referenceHz of unchanged strings, a changed one gets ET + the existing offset', async () => {
    setup();
    await wizard.open({ kind: 'recalibrate', id: 'my-bandura' });
    expect(wizard.name()).toBe('Моя бандура');
    expect(wizard.rows().every((r) => r.state === 'unrecorded' && r.noteSource === 'stored')).toBe(true);
    expect(wizard.rows()[0].prior).toEqual({ hz: MY_BANDURA.strings[0].referenceHz, searchCents: 150 });
    wizard.next();
    await wizard.fillFromLastTake(); // no last take: nothing happens
    expect(fake.io.calibrate).not.toHaveBeenCalled();
    TestBed.inject(RecordingRecognizer).lastTake.set(smallTake('strings-1-21.wav'));
    await wizard.fillFromLastTake();
    expect(fake.io.calibrate).toHaveBeenCalledWith(expect.any(Float32Array), RATE, MY_BANDURA);
    wizard.next();
    wizard.setNote(12, 71);
    expect(wizard.changed()).toEqual({ orders: [12], transposition: false });
    expect(wizard.canSave()).toBe(true);
    expect(await wizard.save()).toBe('my-bandura');

    const saved = TestBed.inject(InstrumentSession).bandura('my-bandura');
    const offset = suggestNotes(MY_BANDURA.strings.map((s) => s.referenceHz), T).offsetCents;
    saved.def.strings.forEach((s, i) => {
      if (i === 11) expect(s).toMatchObject({ writtenMidi: 71, name: 'сі', referenceHz: referenceHz(71, T, offset) });
      else expect(s).toEqual(MY_BANDURA.strings[i]);
    });
    expect(saved.current).toMatchObject({ sourceName: 'strings-1-21.wav' });
    expect(saved.current!.calibration.strings[11].presetHz).toBe(referenceHz(71, T, offset));
  });

  it('W9 from the recorder: recalibration with a take opens on step 2, filled; a re-recorded row makes the source «Майстер» (X8)', async () => {
    setup();
    await wizard.open({ kind: 'recalibrate', id: 'my-bandura', take: smallTake('запис.wav') });
    expect(wizard.step()).toBe(2);
    expect(wizard.measured()).toBe(21);
    wizard.select(3);
    await recordRow();
    expect(wizard.measured()).toBe(21);
    wizard.next();
    vi.useRealTimers();
    expect(await wizard.save()).toBe('my-bandura');
    expect(TestBed.inject(InstrumentSession).bandura('my-bandura').current?.sourceName).toBe('Майстер');
  });

  it('fill from strings-1-21.wav (real calibrate job) fills all 21 rows; saving a new bandura stores it with its calibration, not active (W7)', async () => {
    setup({ calibrate: REAL_WIZARD_IO.calibrate });
    await toStep2();
    vi.useRealTimers();
    TestBed.inject(RecordingRecognizer).lastTake.set(realTake('strings-1-21'));
    await wizard.fillFromLastTake();
    expect(wizard.fillReport()).toEqual({ source: 'strings-1-21.wav', measured: 21, problems: [] });
    expect(wizard.measured()).toBe(21);
    expect(wizard.rows().map((r) => r.note)).toEqual(NOTES);
    expect(wizard.rows().every((r) => r.noteSource === 'suggested' && r.state === 'ok')).toBe(true);
    wizard.next();
    const id = await wizard.save();
    expect(id).not.toBeNull();

    const instruments = TestBed.inject(InstrumentSession);
    expect(instruments.activeId()).toBe('my-bandura');
    const saved = instruments.bandura(id);
    expect(saved.def).toMatchObject({ id, name: 'Бандура 2', transposition: T });
    expect(saved.current?.sourceName).toBe('strings-1-21.wav');
    expect(saved.current?.calibration.strings).toHaveLength(21);
    saved.def.strings.forEach((s) => expect(1200 * Math.log2(s.referenceHz / equalTemperedHz(s.writtenMidi, T))).toBeCloseTo(-31.1, 0));
  }, 60_000);
});
