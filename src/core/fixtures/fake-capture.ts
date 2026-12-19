/** Test-only fakes for the browser pieces a capture session touches (mic stream, AudioContext, worklet node). */
import type { FromCapture } from '../recording/capture/processor';

export class FakeTrack {
  label = 'Fake mic';
  settings: MediaTrackSettings = { sampleRate: 44100, echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  stopped = false;
  private listeners: Array<() => void> = [];
  getSettings() {
    return this.settings;
  }
  addEventListener(type: string, fn: () => void) {
    if (type === 'ended') this.listeners.push(fn);
  }
  stop() {
    this.stopped = true; // like the browser: stop() does NOT fire 'ended'
  }
  /** The device went away. */
  end() {
    this.listeners.forEach((f) => f());
  }
}

export class FakeNode {
  static last: FakeNode;
  /** When false the worklet never answers a flush (device lost). */
  static answerFlush = true;
  /** Chunks the worklet posts when it is flushed, before `flushed`. */
  static pendingOnFlush: FromCapture[] = [];
  port: { onmessage: ((e: { data: FromCapture }) => void) | null; postMessage: (m: unknown) => void };
  flushes = 0;
  disconnected = false;
  constructor() {
    FakeNode.last = this;
    this.port = {
      onmessage: null,
      postMessage: () => {
        this.flushes++;
        if (!FakeNode.answerFlush) return;
        for (const m of FakeNode.pendingOnFlush) this.emit(m);
        this.emit({ type: 'flushed' });
      },
    };
  }
  emit(m: FromCapture) {
    this.port.onmessage?.({ data: m });
  }
  disconnect() {
    this.disconnected = true;
  }
}

export class FakeContext {
  static last: FakeContext;
  /** Forces `sampleRate` regardless of the requested one. */
  static rateOverride: number | null = null;
  static addModuleError: Error | null = null;
  state = 'running';
  sampleRate: number;
  closed = false;
  options: { sampleRate?: number } | undefined;
  audioWorklet = {
    addModule: async () => {
      if (FakeContext.addModuleError) throw FakeContext.addModuleError;
    },
  };
  constructor(options?: { sampleRate?: number }) {
    FakeContext.last = this;
    this.options = options;
    this.sampleRate = FakeContext.rateOverride ?? options?.sampleRate ?? 48000;
  }
  createMediaStreamSource() {
    return { connect: () => undefined, disconnect: () => undefined };
  }
  async resume() {}
  async close() {
    this.closed = true;
    this.state = 'closed';
  }
}

export interface FakeMic {
  track: FakeTrack;
  getUserMedia: ReturnType<typeof vi.fn>;
}

/** Installs the fakes as globals; call from `beforeEach`, and `vi.unstubAllGlobals()` in `afterEach`. */
export function installFakeMic(): FakeMic {
  const track = new FakeTrack();
  FakeNode.answerFlush = true;
  FakeNode.pendingOnFlush = [];
  FakeContext.rateOverride = null;
  FakeContext.addModuleError = null;
  const getUserMedia = vi.fn(async () => ({ getAudioTracks: () => [track], getTracks: () => [track] }));
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:fake' }));
  return { track, getUserMedia };
}

export const chunk = (...xs: number[]): FromCapture => ({ type: 'chunk', samples: Float32Array.from(xs) });
export const domError = (name: string) => Object.assign(new Error(name), { name });
