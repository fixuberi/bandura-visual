import { vi } from 'vitest';
import type { InstrumentDef } from '../../core/instrument';
import type { CalibrationResult, StringMeasurement, StringTake } from '../../core/recognition/recording';
import type { InputDevice, Recording, RecordingSession } from '../../core/recording';
import type { Take } from '../transcription/audio-file';
import type { WizardIo } from '../bandura-wizard/wizard-io';

/** Sample rate of every fake take. */
export const RATE = 48000;
export const detune = (hz: number, cents: number) => hz * 2 ** (cents / 1200);
export const ok = (hz: number): StringMeasurement => ({ kind: 'ok', onset: 0.5, hz, template: [1, 0], grid: { hzStart: 0, hzStep: 1 }, sampleRate: RATE });

/** Specs only: a microphone take driven by the (faked) clock: `peakAt(t)` = what `level()` reports t seconds in. */
export class FakeSession implements RecordingSession {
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
export const PLUCK_AT_1 = (t: number): number => (t >= 1 && t < 1.1 ? 0.5 : t >= 1.1 ? 0.1 : 0.002);
export const SILENT = (): number => 0.002;

/**
 * Specs only: the bandura wizard's outside world (WIZARD_IO) — a fake microphone (labels appear after the first start,
 * as after permission) and a fake DSP: a take measures `queue.shift()` or, by default, its prior −31 cents (so the
 * suggestions are the «Моя бандура» notes); a 1 → 21 take gives each string its reference × `fillRatio`.
 */
export function fakeWizardIo() {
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

/** Specs only: a one-second silent take (for the fill menu; the fake DSP ignores its samples). */
export const smallTake = (fileName = 'strings.wav'): Take => ({ samples: new Float32Array(RATE), sampleRate: RATE, duration: 1, fileName });
