import type { EventTable } from '../schedule/window';
import { type FromWorklet, PROCESSOR_NAME, type ToWorklet } from './protocol';
import { workletSource } from './source';

const SR = 48000;

interface FakeProcessor {
  port: {
    postMessage: (m: FromWorklet) => void;
    onmessage: ((e: { data: ToWorklet }) => void) | null;
  };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

/**
 * Evaluates the exact worklet module source in a fake AudioWorkletGlobalScope (only the globals a real one
 * has), so a stringified function that leans on an outer identifier fails here.
 */
function bootWorklet() {
  let frame = 0;
  let registered: { name: string; ctor: new () => FakeProcessor } | null = null;
  const posted: FromWorklet[] = [];
  class AudioWorkletProcessor {
    port = { postMessage: (m: FromWorklet) => posted.push(m), onmessage: null };
  }
  vi.stubGlobal('AudioWorkletProcessor', AudioWorkletProcessor);
  vi.stubGlobal('sampleRate', SR);
  vi.stubGlobal(
    'registerProcessor',
    (name: string, ctor: new () => FakeProcessor) => (registered = { name, ctor }),
  );
  Object.defineProperty(globalThis, 'currentFrame', { get: () => frame, configurable: true });
  try {
    new Function(workletSource())();
  } finally {
    vi.unstubAllGlobals();
    delete (globalThis as { currentFrame?: number }).currentFrame;
  }
  const reg = registered as { name: string; ctor: new () => FakeProcessor } | null;
  expect(reg?.name).toBe(PROCESSOR_NAME);
  const proc = new reg!.ctor();
  const send = (m: ToWorklet) => proc.port.onmessage!({ data: m });
  /** Renders `seconds` of audio in 128-frame blocks, with the scope's currentFrame advancing. */
  const render = (seconds: number) => {
    const n = Math.round(seconds * SR);
    const out = new Float32Array(n);
    Object.defineProperty(globalThis, 'currentFrame', { get: () => frame, configurable: true });
    try {
      for (let i = 0; i < n; i += 128) {
        const L = new Float32Array(128);
        const R = new Float32Array(128);
        proc.process([], [[L, R]]);
        out.set(L.subarray(0, Math.min(128, n - i)), i);
        expect(R).toEqual(L);
        frame += 128;
      }
    } finally {
      delete (globalThis as { currentFrame?: number }).currentFrame;
    }
    return out;
  };
  return { send, render, posted };
}

const table = (on: number[], end: number): EventTable => ({
  on: Float64Array.from(on),
  string: Int32Array.from(on, () => 6),
  offT: Float64Array.from(on, (t) => t + 0.2),
  offIdx: Int32Array.from(on, (_, i) => i),
  end,
});
const hz = Float64Array.from([59.5, 82, 91, 121, 162, 182, 244]);
const firstSound = (x: Float32Array) => x.findIndex((v) => v !== 0);

describe('worklet processor (built source in a fake scope)', () => {
  it('source references no compiler helpers (they would be undefined in the worklet)', () => {
    expect(workletSource().match(/\b__\w+/g)).toBeNull();
  });

  it('plucks on the exact sample: segment start + position / tempo', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: table([0.1], 5), beatPeriod: 0.75 });
    w.send({
      type: 'segment',
      gen: 1,
      t0: 0.05,
      p0: 0,
      rate: 1,
      loopFrom: 0,
      loopTo: 0,
      damp: false,
    });
    expect(firstSound(w.render(0.3))).toBe(Math.round((0.05 + 0.1) * SR));

    const slow = bootWorklet();
    slow.send({ type: 'load', hz, table: table([0.1], 5), beatPeriod: 0.75 });
    slow.send({
      type: 'segment',
      gen: 1,
      t0: 0.05,
      p0: 0,
      rate: 0.5,
      loopFrom: 0,
      loopTo: 0,
      damp: false,
    });
    expect(firstSound(slow.render(0.5))).toBe(Math.round((0.05 + 0.2) * SR));
  });

  it('metronome clicks on beats of the composition, not of the segment start', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: table([], 5), beatPeriod: 0.5 });
    w.send({ type: 'metronome', on: true });
    w.send({
      type: 'segment',
      gen: 1,
      t0: 0.1,
      p0: 0.25,
      rate: 1,
      loopFrom: 0,
      loopTo: 0,
      damp: false,
    });
    const out = w.render(0.4);
    expect(firstSound(out) - 1).toBe(Math.round((0.1 + 0.25) * SR)); // beat at position 0.5; the sine starts at 0
  });

  it('reports the end with the segment generation and its context time', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: table([0.1], 0.5), beatPeriod: 0 });
    w.send({ type: 'segment', gen: 3, t0: 0, p0: 0, rate: 1, loopFrom: 0, loopTo: 0, damp: false });
    w.render(1);
    expect(w.posted).toHaveLength(1);
    expect(w.posted[0].gen).toBe(3);
    expect(w.posted[0].t).toBeCloseTo(0.5, 3);
  });

  it('loops without ending and replays the first event of the loop each lap', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: table([0.2], 1), beatPeriod: 0 });
    w.send({
      type: 'segment',
      gen: 1,
      t0: 0,
      p0: 0,
      rate: 1,
      loopFrom: 0.2,
      loopTo: 0.5,
      damp: false,
    });
    const out = w.render(1.2);
    expect(w.posted).toHaveLength(0);
    // Plucks at 0.2, 0.5, 0.8, 1.1 s: each restarts the string → a fresh attack right there.
    for (const t of [0.5, 0.8, 1.1]) {
      const at = Math.round(t * SR);
      const before = Math.max(...out.subarray(at - 200, at).map(Math.abs));
      const after = Math.max(...out.subarray(at, at + 200).map(Math.abs));
      expect(after).toBeGreaterThan(before * 2);
    }
  });
});
