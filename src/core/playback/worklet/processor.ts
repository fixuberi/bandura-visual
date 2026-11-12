/**
 * The audio-thread side: an Engine that turns segments + the EventTable into samples, and the
 * AudioWorkletProcessor that hosts it.
 *
 * Per 128-frame block (Engine.process):
 *   1. Scheduling — walk the block in pieces split at pending segment starts. Each playing piece goes through
 *      windowBlock, which reports plucks / damps / voice on-off / clicks / wraps / end as composition travel; the
 *      sink turns travel into a frame offset (travel / rate × sampleRate) and queues an action.
 *   2. Rendering — actions sorted by offset (stable), voices rendered up to each action, action applied, … so
 *      every pluck and every sopilka note starts on its exact sample.
 *
 * Voice part (F16): one sopilka pool next to the strings, rendered into its own buffer and mixed in through a
 * smoothed gain (voiceVolume, 1 = VOICE_AMP as is; ~10 ms ramp, so dragging the slider does not zipper). Voice off → new onsets are ignored and sounding notes
 * fade fast; on → the next onset sounds (no restart mid-note). Damp-all (pause, seek, wrap, end, load) also
 * releases the sopilka.
 *
 * `createEngine` and `installProcessor` run inside the worklet and MUST stay self-contained: they reach
 * windowing and synthesis only through `kit` (property names survive minification; outer identifiers do not).
 * Also no syntax a compiler may lower into helper calls (object spread, `??`, class fields): the helper would
 * live outside the stringified function. processor.spec.ts checks the built source for `__helper` names.
 */
import type { BlockSink, EventTable, createWindower } from '../schedule/window';
import type { createString, StringVoice } from '../synth/string';
import type { createClick } from '../synth/click';
import type { createSopilka } from '../synth/sopilka';
import type { FromWorklet, ToWorklet } from './protocol';

export interface WorkletKit {
  createEngine: typeof createEngine;
  createWindower: typeof createWindower;
  createString: typeof createString;
  createClick: typeof createClick;
  createSopilka: typeof createSopilka;
}

/** The AudioWorkletGlobalScope pieces the processor needs (faked in tests). */
export interface WorkletScope {
  registerProcessor(name: string, ctor: unknown): void;
  AudioWorkletProcessor: unknown;
  sampleRate: number;
  currentFrame(): number;
}

export interface Engine {
  onMessage(msg: ToWorklet): void;
  /** Fill one block; `frame` = absolute frame of out[0]. `right` may be null (mono). */
  process(left: Float32Array, right: Float32Array | null, frame: number): void;
}

export function createEngine(
  kit: WorkletKit,
  sampleRate: number,
  post: (msg: FromWorklet) => void,
): Engine {
  const AMP = 0.5; // pluck peak
  const VOICE_AMP = 0.11; // sopilka sustained peak: the tune is clear, the bandura stays in front
  const MASTER = 0.35;
  const MAX_ACTIONS = 2048;
  const PLUCK = 1;
  const DAMP = 2;
  const CLICK = 3;
  const DAMP_ALL = 4;
  const VOICE_ON = 5;
  const VOICE_OFF = 6;

  const windowBlock = kit.createWindower();
  const click = kit.createClick(sampleRate);
  const sopilka = kit.createSopilka(sampleRate);
  const VOLUME_TAU = 0.01; // seconds; one-pole smoothing of the voice gain
  const volumeCoef = 1 - Math.exp(-1 / (VOLUME_TAU * sampleRate));
  let voiceEnabled = true;
  let voiceTarget = 1;
  let voiceGain = 1;
  let rendering = false; // the first block has run: before it a volume change applies at once
  let voices: StringVoice[] = [];
  let voiceHz: Float64Array = new Float64Array(0);
  let current = new Int32Array(0); // event index ringing on each string, -1 = none
  let table: EventTable | null = null;
  let beatPeriod = 0;
  let metronome = false;

  // Active segment (mutable, reused) and pending ones, ascending by frame.
  const seg = { gen: 0, rate: 0, loopFrom: 0, loopTo: 0, p: 0 };
  let pending: {
    gen: number;
    frame: number;
    p0: number;
    rate: number;
    loopFrom: number;
    loopTo: number;
    damp: boolean;
  }[] = [];

  let mix = new Float32Array(128);
  let voiceMix = new Float32Array(128);
  const actOff = new Int32Array(MAX_ACTIONS);
  const actType = new Int32Array(MAX_ACTIONS);
  const actArg = new Int32Array(MAX_ACTIONS);
  let count = 0;
  // Piece being scheduled: [pieceFrom, pieceTo) offsets inside the block, at frame blockFrame.
  let pieceFrom = 0;
  let pieceTo = 0;
  let blockFrame = 0;
  let endedAt = -1;

  const queue = (type: number, off: number, arg: number) => {
    if (count >= MAX_ACTIONS) return;
    actOff[count] = off;
    actType[count] = type;
    actArg[count] = arg;
    count++;
  };
  const offsetOf = (u: number) => {
    const off = pieceFrom + Math.round((u / seg.rate) * sampleRate);
    return off < pieceFrom ? pieceFrom : off >= pieceTo ? pieceTo - 1 : off;
  };
  const sink: BlockSink = {
    pluck: (i, u) => queue(PLUCK, offsetOf(u), i),
    damp: (i, u) => queue(DAMP, offsetOf(u), i),
    voiceOn: (i, u) => queue(VOICE_ON, offsetOf(u), i),
    voiceOff: (i, u) => queue(VOICE_OFF, offsetOf(u), i),
    click: (u) => queue(CLICK, offsetOf(u), 0),
    wrap: (u) => queue(DAMP_ALL, offsetOf(u), 0),
    end: (u) => {
      const off = offsetOf(u);
      queue(DAMP_ALL, off, 0);
      endedAt = off;
    },
  };

  const apply = (k: number) => {
    const type = actType[k];
    if (type === CLICK) return click.trigger();
    if (type === DAMP_ALL) {
      for (let v = 0; v < voices.length; v++) voices[v].damp();
      current.fill(-1);
      sopilka.releaseAll(false);
      return;
    }
    if (!table) return;
    const i = actArg[k];
    if (type === VOICE_ON) {
      if (voiceEnabled) sopilka.noteOn(i, table.melody.hz[i], VOICE_AMP);
      return;
    }
    if (type === VOICE_OFF) return sopilka.noteOff(i);
    const s = table.string[i];
    if (s < 0 || s >= voices.length) return;
    if (type === PLUCK) {
      voices[s].pluck(AMP);
      current[s] = i;
    } else if (current[s] === i) {
      voices[s].damp();
      current[s] = -1;
    }
  };
  const renderAll = (from: number, to: number) => {
    if (to <= from) return;
    for (let v = 0; v < voices.length; v++) voices[v].render(mix, from, to);
    voiceMix.fill(0, from, to);
    sopilka.render(voiceMix, from, to);
    for (let i = from; i < to; i++) {
      voiceGain += (voiceTarget - voiceGain) * volumeCoef;
      mix[i] += voiceMix[i] * voiceGain;
    }
    click.render(mix, from, to);
  };

  return {
    onMessage(msg) {
      if (msg.type === 'load') {
        const same = msg.hz.length === voiceHz.length && msg.hz.every((h, i) => h === voiceHz[i]);
        if (!same) {
          voices = Array.from(msg.hz, (hz, i) => kit.createString(sampleRate, hz, i + 1));
          voiceHz = Float64Array.from(msg.hz);
        }
        current = new Int32Array(voices.length).fill(-1);
        for (const v of voices) v.damp();
        sopilka.releaseAll(false);
        table = msg.table;
        beatPeriod = msg.beatPeriod;
      } else if (msg.type === 'metronome') {
        metronome = msg.on;
      } else if (msg.type === 'voiceVolume') {
        voiceTarget = msg.volume < 0 ? 0 : msg.volume > 1.5 ? 1.5 : msg.volume || 0;
        if (!rendering) voiceGain = voiceTarget;
      } else if (msg.type === 'voice') {
        voiceEnabled = msg.on;
        if (!voiceEnabled) sopilka.releaseAll(true);
      } else if (msg.type === 'segment') {
        const frame = msg.t0 === -Infinity ? -Infinity : Math.round(msg.t0 * sampleRate);
        pending = pending.filter((s) => s.frame < frame);
        pending.push({
          gen: msg.gen,
          frame,
          p0: msg.p0,
          rate: msg.rate,
          loopFrom: msg.loopFrom,
          loopTo: msg.loopTo,
          damp: msg.damp,
        });
      }
    },

    process(left, right, frame) {
      const n = left.length;
      rendering = true;
      if (mix.length < n) {
        mix = new Float32Array(n);
        voiceMix = new Float32Array(n);
      }
      mix.fill(0, 0, n);
      count = 0;
      blockFrame = frame;

      // 1. Scheduling.
      for (let cursor = 0; cursor < n;) {
        while (pending.length > 0 && pending[0].frame <= blockFrame + cursor) {
          const s = pending.shift()!;
          seg.gen = s.gen;
          seg.rate = s.rate;
          seg.loopFrom = s.loopFrom;
          seg.loopTo = s.loopTo;
          seg.p = s.p0;
          if (s.damp) queue(DAMP_ALL, cursor, 0);
        }
        const stop =
          pending.length > 0 && pending[0].frame < blockFrame + n
            ? pending[0].frame - blockFrame
            : n;
        if (seg.rate > 0 && table) {
          pieceFrom = cursor;
          pieceTo = stop;
          endedAt = -1;
          const travel = (seg.rate * (stop - cursor)) / sampleRate;
          seg.p = windowBlock(seg, seg.p, travel, table, metronome ? beatPeriod : 0, sink);
          if (endedAt >= 0) {
            post({ type: 'ended', gen: seg.gen, t: (blockFrame + endedAt) / sampleRate });
            seg.rate = 0;
          }
        }
        cursor = stop;
      }

      // 2. Rendering, sample-accurate. Insertion sort keeps emission order for equal offsets (wrap before the
      //    plucks that follow it).
      for (let a = 1; a < count; a++) {
        const o = actOff[a];
        const t = actType[a];
        const g = actArg[a];
        let b = a - 1;
        while (b >= 0 && actOff[b] > o) {
          actOff[b + 1] = actOff[b];
          actType[b + 1] = actType[b];
          actArg[b + 1] = actArg[b];
          b--;
        }
        actOff[b + 1] = o;
        actType[b + 1] = t;
        actArg[b + 1] = g;
      }
      let r = 0;
      for (let k = 0; k < count; k++) {
        renderAll(r, actOff[k]);
        if (actOff[k] > r) r = actOff[k];
        apply(k);
      }
      renderAll(r, n);

      for (let i = 0; i < n; i++) left[i] = Math.tanh(mix[i] * MASTER);
      if (right) right.set(left.subarray(0, n));
    },
  };
}

/** Registers the processor in the worklet scope. Runs inside the worklet (see worklet/source.ts). */
export function installProcessor(kit: WorkletKit, scope: WorkletScope): void {
  const Base = scope.AudioWorkletProcessor as new () => { port: MessagePort };
  class BanduraPlayback extends Base {
    declare private readonly engine: Engine; // no class field: nothing for a compiler to lower
    constructor() {
      super();
      this.engine = kit.createEngine(kit, scope.sampleRate, (msg) => this.port.postMessage(msg));
      this.port.onmessage = (e: MessageEvent<ToWorklet>) => this.engine.onMessage(e.data);
    }
    process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
      const out = outputs[0];
      if (out && out[0]) this.engine.process(out[0], out[1] || null, scope.currentFrame());
      return true;
    }
  }
  scope.registerProcessor('bandura-playback', BanduraPlayback);
}
