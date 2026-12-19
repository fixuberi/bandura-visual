import { vi } from 'vitest';
import { RecordingError, type CaptureInfo, type InputDevice, type ListeningSession, type RecordingErrorKind } from '../../core/recording';
import type { TunerIo } from '../pages/instruments/tuner/tuner-io';

/** Sample rate of every fake session and tone. */
export const RATE = 48000;
/** Frames per chunk, as the capture worklet posts them. */
export const CHUNK = 1024;

/** Specs only: a live microphone session; the spec plays samples into it as the capture worklet would. */
export class FakeListening implements ListeningSession {
  readonly info: CaptureInfo = {
    sampleRate: RATE,
    deviceLabel: 'Мікрофон (USB Audio)',
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };
  stopped = false;
  constructor(
    readonly deviceId: string | undefined,
    private readonly onSamples: (samples: Float32Array) => void,
    private readonly onLost: (() => void) | undefined,
  ) {}
  level() {
    return 0;
  }
  stop() {
    this.stopped = true;
  }
  /** `x` in CHUNK-frame pieces; `after` runs after each one. Nothing once stopped (like the real session). */
  play(x: Float32Array, after?: () => void) {
    for (let i = 0; i < x.length && !this.stopped; i += CHUNK) {
      this.onSamples(x.slice(i, i + CHUNK));
      after?.();
    }
  }
  /** The device went away (track 'ended'); never after stop(). */
  lose() {
    if (!this.stopped) this.onLost?.();
  }
}

/**
 * Specs only: the tuner's outside world (TUNER_IO) — two microphones whose labels appear after the first start (as
 * after permission); `state.fail` makes starts throw that RecordingError kind (or `state.failWith` that error);
 * `hold()` keeps the next starts pending until its release function runs (a start that resolves late).
 */
export function fakeTunerIo() {
  const sessions: FakeListening[] = [];
  const state: { permission: boolean; fail: RecordingErrorKind | null; failWith: unknown; gate: Promise<void> | null } = {
    permission: false,
    fail: null,
    failWith: null,
    gate: null,
  };
  const io: TunerIo = {
    listInputs: vi.fn(async (): Promise<InputDevice[]> => [
      { deviceId: 'usb', label: state.permission ? 'Мікрофон (USB Audio)' : '' },
      { deviceId: 'cam', label: state.permission ? 'Камера' : '' },
    ]),
    startListening: vi.fn(async (o: { deviceId?: string; onSamples: (s: Float32Array) => void; onLost?: () => void }) => {
      if (state.gate) await state.gate;
      if (state.failWith) throw state.failWith;
      if (state.fail) throw new RecordingError(state.fail, new Error(state.fail));
      state.permission = true;
      const s = new FakeListening(o.deviceId, o.onSamples, o.onLost);
      sessions.push(s);
      return s;
    }),
  };
  const hold = (): (() => void) => {
    let open!: () => void;
    state.gate = new Promise<void>((r) => (open = r));
    return () => {
      state.gate = null;
      open();
    };
  };
  return { io, sessions, state, hold };
}

function random(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

/** A plucked string at RATE: 6 partials at 1/k decaying with τ = `decay` s, over −70 dBFS noise. */
export function pluck(f0: number, seconds: number, opts: { amp?: number; decay?: number; seed?: number } = {}): Float32Array {
  const { amp = 0.3, decay = 0.8, seed = 1 } = opts;
  const n = Math.round(seconds * RATE);
  const x = new Float32Array(n);
  const rand = random(seed);
  for (let k = 1; k <= 6; k++) {
    const w = (2 * Math.PI * k * f0) / RATE;
    const a = (amp / k) * 0.4;
    const ph = Math.PI * (rand() + 1);
    for (let i = 0; i < n; i++) x[i] += a * Math.exp(-i / RATE / decay) * Math.sin(w * i + ph);
  }
  for (let i = 0; i < n; i++) x[i] += 3e-4 * rand();
  return x;
}

/** −70 dBFS noise at RATE. */
export function silence(seconds: number, seed = 9): Float32Array {
  const rand = random(seed);
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => 3e-4 * rand());
}

export function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
