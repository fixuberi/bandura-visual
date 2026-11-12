/**
 * core/playback — how the piece sounds and how time goes.
 *
 * ONE CLOCK: AudioContext.currentTime. Nothing is scheduled on the main thread; plucks are placed on exact
 * samples inside an AudioWorklet (O14). The main thread only describes WHERE the piece is, as Segments:
 *
 *   Transport (this file, main thread)                       AudioWorklet (worklet/processor.ts)
 *   load(timeline)  ── load {hz, EventTable, beat} ───────►  one Karplus-Strong voice per string
 *                                                             + one sopilka pool for Timeline.melody (F16)
 *   play/pause/seek/tempo/loop                                every 128-frame block:
 *     new Segment {t0 = now + 30 ms, p0, rate, loop}            windowBlock → plucks/damps/voice on-off/
 *     ├─ TimeMap.push (for now())                                 clicks/wrap/end at exact frame offsets → render
 *   setVoiceEnabled ── voice {on} ───────────────────────►    off: ignore onsets, fade sounding notes
 *   setVoiceVolume  ── voiceVolume {v} ──────────────────►    sopilka gain 0–1.5, smoothed ~10 ms
 *     └─ ── segment {gen, …} ───────────────────────────────►  activates the segment on frame round(t0·sr)
 *   state → stopped  ◄──────────────────── ended {gen, t} ──  position reached the end (no loop)
 *
 * Both sides follow the same rule (clock/segment.ts): from t0 the position moves from p0 at `rate`
 * (tempo factor) composition s per audio s, wrapping loopTo → loopFrom, stopping at the end. Segments start a
 * little in the future so the worklet gets them before they apply; the old segment keeps playing until then.
 *
 * now() = TimeMap.positionAt(currentTime − outputLatency (else baseLatency) − calibration). TimeMap keeps the
 * recent segments, so right after a change now() still follows the segment that is audible. While not playing,
 * a seek replaces the history (the highlight jumps at once). Lookup is a short backwards scan, no allocation.
 *
 * Where things are:
 *   clock/segment.ts    — Segment, positionAt, TimeMap: audio time → composition position.
 *   schedule/window.ts  — EventTable (Timeline as typed arrays), windowBlock: actions inside one block.
 *   synth/string.ts     — Karplus-Strong string at real Hz; synth/sopilka.ts — the voice part (sustained flute
 *                         tone + breath + vibrato, small polyphonic pool); synth/click.ts — metronome click.
 *   worklet/            — protocol.ts (messages), processor.ts (Engine + AudioWorkletProcessor),
 *                         source.ts (worklet module as a Blob URL built from the functions above; why: there).
 * Voice Hz = written pitch in the instrument tuning (schedule/window.ts voiceHz), so it sings with the strings.
 * Tempo scales the voice like the strings: note lengths change, pitch does not (Hz are fixed, times are windowed).
 * Everything except this file and worklet/source.ts's Blob call runs without Web Audio (unit-tested in Vitest).
 */
import type { Instrument } from '../instrument';
import type { Timeline } from '../timeline';
import { type Segment, TimeMap } from './clock/segment';
import type { LoopRange, PlaybackState, Transport } from './contract';
import { buildEventTable } from './schedule/window';
import {
  type FromWorklet,
  type LoadMessage,
  PROCESSOR_NAME,
  type ToWorklet,
} from './worklet/protocol';
import { workletUrl } from './worklet/source';

export type { LoopRange, PlaybackState, PlaybackStatus, Transport } from './contract';

/** Lead time for a new segment: longer than message delivery + one render quantum. */
const START_AHEAD = 0.03;
const MIN_TEMPO = 0.25;
const MAX_TEMPO = 1.5;
/** Shorter loops are ignored (a click on the piano-roll is not a selection). */
const MIN_LOOP = 0.05;

export function createTransport(): Transport {
  let ctx: AudioContext | null = null;
  let node: AudioWorkletNode | null = null;
  let ready: Promise<void> | null = null;
  let disposed = false;
  let playRequest = 0;

  let load: Omit<LoadMessage, 'type'> | null = null;
  let duration = 0;
  let gen = 0;
  let calibrationSec = 0;
  let state: PlaybackState = {
    status: 'stopped',
    position: 0,
    tempoFactor: 1,
    loop: null,
    metronome: false,
    voice: true,
    voiceVolume: 1,
    latencyCalibrationMs: 0,
  };
  const listeners = new Set<(s: PlaybackState) => void>();

  const segment = (t0: number, p0: number, rate: number): Segment => ({
    t0,
    p0,
    rate,
    loopFrom: state.loop?.from ?? 0,
    loopTo: state.loop?.to ?? 0,
    end: duration,
  });
  const map = new TimeMap(segment(-Infinity, 0, 0));

  const post = (msg: ToWorklet) => node?.port.postMessage(msg);
  const send = (s: Segment, damp: boolean) =>
    post({
      type: 'segment',
      gen: ++gen,
      t0: s.t0,
      p0: s.p0,
      rate: s.rate,
      loopFrom: s.loopFrom,
      loopTo: s.loopTo,
      damp,
    });

  const setState = (patch: Partial<PlaybackState>) => {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l(state);
  };

  /** While playing: continue from the current position (or jump to p0) at t0 = now + START_AHEAD. */
  const reanchor = (rate: number, damp: boolean, p0?: number): Segment => {
    const t0 = ctx!.currentTime + START_AHEAD;
    const s = segment(t0, p0 ?? map.positionAt(t0), rate);
    map.push(s);
    send(s, damp);
    return s;
  };
  /** While not playing: the position is p everywhere, effective at once. */
  const rest = (p: number, damp: boolean) => {
    const s = segment(-Infinity, p, 0);
    map.reset(s);
    send(s, damp);
  };
  const playing = () => state.status === 'playing' && ctx !== null;

  const onWorklet = (msg: FromWorklet) => {
    if (msg.type !== 'ended' || msg.gen !== gen || state.status !== 'playing') return;
    map.push(segment(msg.t, 0, 0)); // audible position runs to the end, then shows 0
    setState({ status: 'stopped', position: 0 });
  };

  const ensureEngine = (): Promise<void> => {
    if (ready) return ready;
    if (typeof AudioContext === 'undefined')
      return Promise.reject(new Error('Web Audio is not available'));
    const c = new AudioContext({ latencyHint: 'interactive' });
    ctx = c;
    ready = c.audioWorklet.addModule(workletUrl()).then(() => {
      if (disposed) return;
      node = new AudioWorkletNode(c, PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      node.port.onmessage = (e: MessageEvent<FromWorklet>) => onWorklet(e.data);
      node.connect(c.destination);
      if (load) post({ type: 'load', ...load });
      post({ type: 'metronome', on: state.metronome });
      post({ type: 'voice', on: state.voice });
      post({ type: 'voiceVolume', volume: state.voiceVolume });
      rest(state.position, false);
    });
    return ready;
  };

  return {
    load(timeline: Timeline, instrument: Instrument, tempoBpm: number) {
      playRequest++;
      duration = timeline.duration;
      load = {
        hz: Float64Array.from(instrument.strings, (s) => s.hz),
        table: buildEventTable(timeline, instrument),
        beatPeriod: tempoBpm > 0 ? 60 / tempoBpm : 0,
      };
      post({ type: 'load', ...load });
      state = { ...state, loop: null };
      rest(0, true);
      setState({ status: 'stopped', position: 0 });
    },

    async play() {
      const request = ++playRequest;
      // First call: create + resume the context inside the user gesture; the worklet module loads meanwhile.
      const starting = ensureEngine();
      await Promise.all([ctx?.resume(), starting]);
      if (request !== playRequest || disposed || !load || state.status === 'playing') return;
      let p = state.position;
      if (state.loop && p >= state.loop.to) p = state.loop.from;
      if (!state.loop && p >= duration) p = 0;
      reanchor(state.tempoFactor, false, p);
      setState({ status: 'playing', position: p });
    },

    pause() {
      playRequest++;
      if (!playing()) return;
      const s = reanchor(0, true);
      setState({ status: 'paused', position: s.p0 });
    },

    seek(position: number) {
      const p = Math.min(Math.max(0, Number.isFinite(position) ? position : 0), duration);
      if (playing()) reanchor(state.tempoFactor, true, p);
      else rest(p, true);
      setState({ position: p });
    },

    setTempo(factor: number) {
      const f = Math.min(MAX_TEMPO, Math.max(MIN_TEMPO, Number.isFinite(factor) ? factor : 1));
      if (f === state.tempoFactor) return;
      state = { ...state, tempoFactor: f };
      if (playing()) reanchor(f, false);
      setState({});
    },

    setLoop(range: LoopRange | null) {
      let loop: LoopRange | null = null;
      if (range) {
        const from = Math.max(0, Math.min(range.from, range.to));
        const to = Math.min(duration, Math.max(range.from, range.to));
        if (to - from >= MIN_LOOP) loop = { from, to };
      }
      state = { ...state, loop };
      if (playing()) reanchor(state.tempoFactor, false);
      else rest(state.position, false);
      setState({});
    },

    setMetronome(on: boolean) {
      post({ type: 'metronome', on });
      setState({ metronome: on });
    },

    setVoiceEnabled(on: boolean) {
      post({ type: 'voice', on });
      setState({ voice: on });
    },

    setVoiceVolume(v: number) {
      const volume = Number.isFinite(v) ? Math.min(1.5, Math.max(0, v)) : 1;
      post({ type: 'voiceVolume', volume });
      setState({ voiceVolume: volume });
    },

    setLatencyCalibration(ms: number) {
      const v = Number.isFinite(ms) ? ms : 0;
      calibrationSec = v / 1000;
      setState({ latencyCalibrationMs: v });
    },

    now(): number {
      const c = ctx;
      if (c === null) return state.position;
      const latency = c.outputLatency || c.baseLatency || 0;
      return map.positionAt(c.currentTime - latency - calibrationSec);
    },

    state: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    dispose() {
      disposed = true;
      playRequest++;
      listeners.clear();
      node?.disconnect();
      node = null;
      void ctx?.close();
    },
  };
}
