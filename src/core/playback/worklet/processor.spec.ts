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

const noMelody: EventTable['melody'] = {
  on: new Float64Array(0),
  hz: new Float64Array(0),
  offT: new Float64Array(0),
  offIdx: new Int32Array(0),
};
const table = (on: number[], end: number): EventTable => ({
  on: Float64Array.from(on),
  string: Int32Array.from(on, () => 6),
  offT: Float64Array.from(on, (t) => t + 0.2),
  offIdx: Int32Array.from(on, (_, i) => i),
  end,
  melody: noMelody,
});
const hz = Float64Array.from([59.5, 82, 91, 121, 162, 182, 244]);
/** No strings; voice notes [on, off, Hz] in composition seconds. */
const sung = (notes: [number, number, number][], end: number): EventTable => {
  const offOrder = notes.map((_, i) => i).sort((a, b) => notes[a][1] - notes[b][1]);
  return {
    ...table([], end),
    melody: {
      on: Float64Array.from(notes, (n) => n[0]),
      hz: Float64Array.from(notes, (n) => n[2]),
      offT: Float64Array.from(offOrder, (i) => notes[i][1]),
      offIdx: Int32Array.from(offOrder),
    },
  };
};
const play = { type: 'segment', gen: 1, t0: 0, p0: 0, rate: 1, loopFrom: 0, loopTo: 0, damp: false } as const;
const rms = (x: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = Math.round(from * SR); i < Math.round(to * SR); i++) s += x[i] * x[i];
  return Math.sqrt(s / (Math.round(to * SR) - Math.round(from * SR)));
};
const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** Zero crossings per second upwards in [from, to) → a rough pitch. */
const crossingsHz = (x: Float32Array, from: number, to: number) => {
  let n = 0;
  for (let i = Math.round(from * SR) + 1; i < Math.round(to * SR); i++) if (x[i - 1] < 0 && x[i] >= 0) n++;
  return n / (to - from);
};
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

  it('voice: starts on the exact sample and holds for its duration (sustained, not a pluck)', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: sung([[0.1, 0.6, 440]], 2), beatPeriod: 0 });
    w.send({ ...play, t0: 0.05 });
    const out = w.render(1);
    expect(firstSound(out)).toBe(Math.round(0.15 * SR));
    const held = rms(out, 0.3, 0.4);
    expect(rms(out, 0.6, 0.65)).toBeGreaterThan(held * 0.85); // still there right before tOff (0.65 s)
    expect(rms(out, 0.78, 0.8)).toBeLessThan(held * 0.01); // released ≈ 100 ms after
  });

  it('voice: tempo scales the note length, not the pitch', () => {
    const lengths = [1, 0.5].map((rate) => {
      const w = bootWorklet();
      w.send({ type: 'load', hz, table: sung([[0, 0.4, 440]], 2), beatPeriod: 0 });
      w.send({ ...play, rate });
      const out = w.render(1.2);
      expect(crossingsHz(out, 0.1, 0.35)).toBeCloseTo(440, -1);
      const held = rms(out, 0.1, 0.2);
      let t = 0.1;
      while (t < 1.2 && rms(out, t, t + 0.01) > held * 0.5) t += 0.005;
      return t;
    });
    expect(lengths[0]).toBeCloseTo(0.4, 1);
    expect(lengths[1]).toBeCloseTo(0.8, 1);
  });

  it('voice off: silence; switched off mid-note fades within ~30 ms; on again waits for the next onset', () => {
    const notes: [number, number, number][] = [
      [0, 0.5, 440],
      [0.6, 1.2, 494],
    ];
    const off = bootWorklet();
    off.send({ type: 'load', hz, table: sung(notes, 2), beatPeriod: 0 });
    off.send({ type: 'voice', on: false });
    off.send(play);
    expect(peak(off.render(1.5))).toBe(0);

    const w = bootWorklet();
    w.send({ type: 'load', hz, table: sung(notes, 2), beatPeriod: 0 });
    w.send(play);
    const a = w.render(0.2);
    const held = rms(a, 0.1, 0.2);
    w.send({ type: 'voice', on: false });
    const b = w.render(0.2); // 0.2–0.4
    expect(rms(b, 0.03, 0.05)).toBeLessThan(held * 0.01);
    w.send({ type: 'voice', on: true });
    const c = w.render(0.6); // 0.4–1.0: note 1 is not restarted; note 2 at 0.6
    expect(peak(c.subarray(0, Math.round(0.19 * SR)))).toBe(0);
    expect(rms(c, 0.3, 0.4)).toBeGreaterThan(held * 0.8);
  });

  it('voice: a seek (damping segment) releases the sounding note; a loop replays the voice note each lap', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: sung([[0.1, 1.5, 440]], 3), beatPeriod: 0 });
    w.send(play);
    const a = w.render(0.4);
    const held = rms(a, 0.25, 0.35);
    w.send({ type: 'segment', gen: 2, t0: 0.4, p0: 2, rate: 1, loopFrom: 0, loopTo: 0, damp: true });
    const b = w.render(0.3);
    expect(rms(b, 0.15, 0.2)).toBeLessThan(held * 0.01);

    const loop = bootWorklet();
    loop.send({ type: 'load', hz, table: sung([[0.2, 0.4, 440]], 3), beatPeriod: 0 });
    loop.send({ ...play, loopFrom: 0, loopTo: 0.6 });
    const out = loop.render(1.9);
    for (const lap of [0, 0.6, 1.2]) {
      expect(rms(out, lap + 0.3, lap + 0.4)).toBeGreaterThan(held * 0.8);
      expect(rms(out, lap + 0.54, lap + 0.6)).toBeLessThan(held * 0.02);
    }
  });

  it('voice volume: scales the sopilka proportionally (0 silent, 0.5 half), clamps, survives off/on', () => {
    const run = (volume: number | null, toggle = false) => {
      const w = bootWorklet();
      w.send({ type: 'load', hz, table: sung([[0, 1.9, 440]], 2), beatPeriod: 0 });
      if (volume !== null) w.send({ type: 'voiceVolume', volume });
      w.send(play);
      if (!toggle) return w.render(1);
      const a = w.render(0.5);
      w.send({ type: 'voice', on: false });
      w.send({ type: 'voice', on: true });
      w.send({ type: 'segment', gen: 2, t0: 0.5, p0: 0, rate: 1, loopFrom: 0, loopTo: 0, damp: true });
      const b = w.render(0.5);
      const out = new Float32Array(a.length + b.length);
      out.set(a);
      out.set(b, a.length);
      return out;
    };
    const full = rms(run(null), 0.5, 1);
    expect(peak(run(0))).toBe(0);
    expect(rms(run(0.5), 0.5, 1) / full).toBeGreaterThan(0.49);
    expect(rms(run(0.5), 0.5, 1) / full).toBeLessThan(0.51);
    expect(rms(run(1.5), 0.5, 1) / full).toBeGreaterThan(1.49);
    expect(rms(run(1.5), 0.5, 1) / full).toBeLessThan(1.51);
    expect(rms(run(9), 0.5, 1) / full).toBeLessThan(1.51); // clamped
    expect(peak(run(-3))).toBe(0);
    expect(rms(run(0.5, true), 0.7, 1) / full).toBeGreaterThan(0.45); // chosen volume restored after off/on + seek
  });

  it('voice volume: a change mid-note is smoothed (no click)', () => {
    const w = bootWorklet();
    w.send({ type: 'load', hz, table: sung([[0, 1.9, 440]], 2), beatPeriod: 0 });
    w.send(play);
    const a = w.render(0.5);
    w.send({ type: 'voiceVolume', volume: 0 });
    const b = w.render(0.5);
    const step = (x: Float32Array, from: number, to: number) => {
      let m = 0;
      for (let i = Math.round(from * SR) + 1; i < Math.round(to * SR); i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
      return m;
    };
    expect(step(b, 0, 0.5)).toBeLessThan(step(a, 0.3, 0.5) * 1.2); // no jump beyond the tone's own slope
    expect(rms(b, 0.2, 0.5)).toBeLessThan(rms(a, 0.3, 0.5) * 0.01); // settles to silence
  });

  it('voice level: clear but under the bandura; dense chords + voice stay far from clipping', () => {
    const pluck = bootWorklet();
    pluck.send({ type: 'load', hz, table: table([0], 2), beatPeriod: 0 }); // string 7, 244 Hz
    pluck.send(play);
    const p = pluck.render(1);
    const voice = bootWorklet();
    voice.send({ type: 'load', hz, table: sung([[0, 1, 244]], 2), beatPeriod: 0 });
    voice.send(play);
    const v = voice.render(1);
    const ratio = rms(v, 0.1, 1) / rms(p, 0, 0.3);
    expect(ratio).toBeGreaterThan(0.6); // as loud as one fresh pluck, give or take
    expect(ratio).toBeLessThan(1.2);

    const both = bootWorklet();
    const chord = [0, 1, 2, 3, 4, 5, 6];
    both.send({
      type: 'load',
      hz,
      table: {
        ...sung([[0, 1.5, 488], [0.25, 1.5, 435]], 2),
        on: Float64Array.from(chord, () => 0),
        string: Int32Array.from(chord),
        offT: Float64Array.from(chord, () => 1),
        offIdx: Int32Array.from(chord),
      },
      beatPeriod: 0,
    });
    both.send(play);
    expect(peak(both.render(1.5))).toBeLessThan(0.6);

    const loud = bootWorklet(); // the same chord with the voice at 150%
    loud.send({
      type: 'load',
      hz,
      table: {
        ...sung([[0, 1.5, 488], [0.25, 1.5, 435]], 2),
        on: Float64Array.from(chord, () => 0),
        string: Int32Array.from(chord),
        offT: Float64Array.from(chord, () => 1),
        offIdx: Int32Array.from(chord),
      },
      beatPeriod: 0,
    });
    loud.send({ type: 'voiceVolume', volume: 1.5 });
    loud.send(play);
    expect(peak(loud.render(1.5))).toBeLessThan(0.6);
  });
});
