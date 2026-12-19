import { createInstrument, MY_BANDURA } from '../instrument';
import type { Timeline } from '../timeline';
import { createTransport } from './index';
import type { SegmentMessage, ToWorklet } from './worklet/protocol';
import { PROCESSOR_NAME } from './worklet/protocol';

const myBandura = createInstrument(MY_BANDURA);

/** Minimal Web Audio stand-ins: a clock we move by hand and a node that records messages. */
class FakeContext {
  static last: FakeContext;
  currentTime = 10;
  outputLatency = 0.1;
  baseLatency = 0.01;
  destination = {};
  audioWorklet = { addModule: vi.fn(async () => undefined) };
  resume = vi.fn(async () => undefined);
  close = vi.fn(async () => undefined);
  constructor() {
    FakeContext.last = this;
  }
}
class FakeNode {
  static last: FakeNode;
  sent: ToWorklet[] = [];
  port = {
    postMessage: (m: ToWorklet) => this.sent.push(m),
    onmessage: null as ((e: { data: unknown }) => void) | null,
  };
  connect = vi.fn();
  disconnect = vi.fn();
  constructor(
    _ctx: unknown,
    readonly name: string,
  ) {
    FakeNode.last = this;
  }
}

const timeline: Timeline = {
  events: [
    { stringId: 's7', noteId: 'n1', tOn: 0, tOff: 1, grace: false },
    { stringId: 's8', noteId: 'n2', tOn: 1, tOff: 2, grace: false },
  ],
  missing: [],
  melody: [{ noteId: 'v1', pitchMidi: 62, tOn: 0.5, tOff: 1.5 }],
  systemTimes: [0],
  duration: 4,
};

beforeEach(() => {
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('AudioWorkletNode', FakeNode);
  // jsdom has no createObjectURL.
  Object.defineProperty(URL, 'createObjectURL', {
    value: () => 'blob:worklet',
    configurable: true,
    writable: true,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const segments = () => FakeNode.last.sent.filter((m): m is SegmentMessage => m.type === 'segment');

describe('Transport', () => {
  it('play: loads the worklet, posts the timeline and a segment starting just ahead', async () => {
    const t = createTransport();
    t.load(timeline, myBandura, 80);
    expect(t.now()).toBe(0); // no AudioContext yet
    await t.play();
    expect(FakeNode.last.name).toBe(PROCESSOR_NAME);
    const load = FakeNode.last.sent.find((m) => m.type === 'load');
    expect(load && load.type === 'load' && load.beatPeriod).toBe(0.75);
    const play = segments().at(-1)!;
    expect(play).toMatchObject({ p0: 0, rate: 1, damp: false });
    expect(play.t0).toBeGreaterThan(10);
    expect(t.state().status).toBe('playing');
  });

  it('now() = position at currentTime − outputLatency − calibration', async () => {
    const t = createTransport();
    t.load(timeline, myBandura, 80);
    await t.play();
    const t0 = segments().at(-1)!.t0;
    const ctx = FakeContext.last;
    ctx.currentTime = t0 + 1.1;
    expect(t.now()).toBeCloseTo(1.0, 9);
    t.setLatencyCalibration(200);
    expect(t.now()).toBeCloseTo(0.8, 9);
    ctx.outputLatency = 0; // unknown → baseLatency
    expect(t.now()).toBeCloseTo(0.89, 9);
  });

  it('tempo change mid-play re-anchors at the current position; the audible past keeps the old rate', async () => {
    const t = createTransport();
    t.load(timeline, myBandura, 80);
    await t.play();
    const ctx = FakeContext.last;
    ctx.outputLatency = 0;
    ctx.baseLatency = 0;
    const start = segments().at(-1)!.t0;
    ctx.currentTime = start + 1;
    t.setTempo(0.5);
    const change = segments().at(-1)!;
    expect(change.rate).toBe(0.5);
    expect(change.p0).toBeCloseTo(change.t0 - start, 9);
    ctx.currentTime = change.t0 + 2;
    expect(t.now()).toBeCloseTo(change.p0 + 1, 9);
    t.setTempo(9);
    expect(t.state().tempoFactor).toBe(1.5);
  });

  it('pause damps and freezes; seek while paused moves now() at once; play resumes there', async () => {
    const t = createTransport();
    t.load(timeline, myBandura, 80);
    await t.play();
    const ctx = FakeContext.last;
    ctx.outputLatency = 0;
    ctx.currentTime = segments().at(-1)!.t0 + 1;
    t.pause();
    const pause = segments().at(-1)!;
    expect(pause).toMatchObject({ rate: 0, damp: true });
    expect(t.state()).toMatchObject({ status: 'paused', position: pause.p0 });
    t.seek(2.5);
    expect(t.now()).toBe(2.5);
    expect(segments().at(-1)!.t0).toBe(-Infinity);
    await t.play();
    expect(segments().at(-1)).toMatchObject({ p0: 2.5, rate: 1 });
  });

  it('loop: clamps to the piece, ignores tiny ranges, play from past the loop starts at its beginning', async () => {
    const t = createTransport();
    t.load(timeline, myBandura, 80);
    t.setLoop({ from: 3, to: 9 });
    expect(t.state().loop).toEqual({ from: 3, to: 4 });
    t.setLoop({ from: 1, to: 1.01 });
    expect(t.state().loop).toBeNull();
    t.setLoop({ from: 1, to: 2 });
    t.seek(3);
    await t.play();
    expect(segments().at(-1)).toMatchObject({ p0: 1, loopFrom: 1, loopTo: 2 });
  });

  it('ended from the worklet stops playback (stale generations are ignored)', async () => {
    const t = createTransport();
    const states: string[] = [];
    t.subscribe((s) => states.push(s.status));
    t.load(timeline, myBandura, 80);
    await t.play();
    const gen = segments().at(-1)!.gen;
    FakeNode.last.port.onmessage!({ data: { type: 'ended', gen: gen - 1, t: 20 } });
    expect(t.state().status).toBe('playing');
    FakeNode.last.port.onmessage!({ data: { type: 'ended', gen, t: 20 } });
    expect(t.state()).toMatchObject({ status: 'stopped', position: 0 });
    expect(states).toEqual(['stopped', 'playing', 'stopped']);
  });

  it('voice: on by default, loaded with the strings; the switch reaches the worklet and the state', async () => {
    const t = createTransport();
    expect(t.state().voice).toBe(true);
    t.setVoiceEnabled(false); // before the engine exists: remembered, sent on start
    t.load(timeline, myBandura, 80);
    await t.play();
    const load = FakeNode.last.sent.find((m) => m.type === 'load');
    expect(load && load.type === 'load' && [...load.table.melody.hz]).toEqual([MY_BANDURA.strings[6].referenceHz]); // D4 = string 7 «ре»
    expect(FakeNode.last.sent.filter((m) => m.type === 'voice')).toEqual([{ type: 'voice', on: false }]);
    expect(t.state().voice).toBe(false);
    const states: boolean[] = [];
    t.subscribe((s) => states.push(s.voice));
    t.setVoiceEnabled(true);
    expect(FakeNode.last.sent.at(-1)).toEqual({ type: 'voice', on: true });
    expect(states).toEqual([true]);
    expect(t.state().status).toBe('playing'); // no re-anchor, no damping of the strings
  });

  it('voice volume: default 1, clamped to 0–1.5, remembered before the engine, independent of the switch', async () => {
    const t = createTransport();
    expect(t.state().voiceVolume).toBe(1);
    t.setVoiceVolume(0.4);
    t.load(timeline, myBandura, 80);
    await t.play();
    expect(FakeNode.last.sent.filter((m) => m.type === 'voiceVolume')).toEqual([{ type: 'voiceVolume', volume: 0.4 }]);
    t.setVoiceVolume(7);
    expect(t.state().voiceVolume).toBe(1.5);
    expect(FakeNode.last.sent.at(-1)).toEqual({ type: 'voiceVolume', volume: 1.5 });
    t.setVoiceVolume(-1);
    expect(t.state().voiceVolume).toBe(0);
    t.setVoiceVolume(0.7);
    t.setVoiceEnabled(false);
    t.setVoiceEnabled(true);
    t.seek(1);
    expect(t.state().voiceVolume).toBe(0.7);
    expect(t.state().status).toBe('playing');
  });
});
