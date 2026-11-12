/**
 * What happens inside one audio block: which strings to pluck or damp, which voice notes start or stop, which
 * metronome beats click, where the loop wraps and whether the piece ends — each with its exact offset inside the block.
 *
 * `createWindower` runs inside the worklet, so it MUST stay self-contained: no outer identifiers, no classes, no
 * imports (it is stringified by worklet/source.ts). Types are fine; they are erased.
 */
import type { Instrument } from '../../instrument';
import type { Timeline } from '../../timeline';

/** Timeline flattened to typed arrays (cheap to post to the worklet and to binary-search there). */
export interface EventTable {
  /** tOn per event, ascending. */
  on: Float64Array;
  /** String index (into the instrument's ordered strings) per event. */
  string: Int32Array;
  /** tOff values, ascending, and the event each belongs to. */
  offT: Float64Array;
  offIdx: Int32Array;
  /** Timeline duration (s at 100 %). */
  end: number;
  /** Timeline.melody, same layout: on ascending, Hz (voiceHz), off times ascending + their event. */
  melody: { on: Float64Array; hz: Float64Array; offT: Float64Array; offIdx: Int32Array };
}

/** Playback rule for one block: start position, tempo factor, loop. */
export interface BlockRule {
  rate: number;
  loopFrom: number;
  /** loopTo <= loopFrom → no loop. */
  loopTo: number;
}

/** Receives actions; `u` = composition seconds travelled since the block start (offset = u / rate). */
export interface BlockSink {
  pluck(event: number, u: number): void;
  damp(event: number, u: number): void;
  /** Melody event starts / stops (index into EventTable.melody). */
  voiceOn(event: number, u: number): void;
  voiceOff(event: number, u: number): void;
  click(u: number): void;
  wrap(u: number): void;
  end(u: number): void;
}

export function buildEventTable(timeline: Timeline, instrument: Instrument): EventTable {
  const index = new Map(instrument.strings.map((s, i) => [s.id, i]));
  const kept = timeline.events.filter((e) => index.has(e.stringId)).sort((a, b) => a.tOn - b.tOn);
  const offOrder = kept.map((_, i) => i).sort((a, b) => kept[a].tOff - kept[b].tOff);
  const sung = [...timeline.melody].sort((a, b) => a.tOn - b.tOn);
  const sungOff = sung.map((_, i) => i).sort((a, b) => sung[a].tOff - sung[b].tOff);
  return {
    on: Float64Array.from(kept, (e) => e.tOn),
    string: Int32Array.from(kept, (e) => index.get(e.stringId)!),
    offT: Float64Array.from(offOrder, (i) => kept[i].tOff),
    offIdx: Int32Array.from(offOrder),
    end: timeline.duration,
    melody: {
      on: Float64Array.from(sung, (e) => e.tOn),
      hz: Float64Array.from(sung, (e) => voiceHz(e.pitchMidi, instrument)),
      offT: Float64Array.from(sungOff, (i) => sung[i].tOff),
      offIdx: Int32Array.from(sungOff),
    },
  };
}

/**
 * Hz of a written voice pitch IN THE INSTRUMENT'S TUNING: the nearest string by written MIDI, moved by the
 * remaining semitones. The strings sound at measured Hz (my bandura ≈ 3 semitones under concert pitch), so a
 * voice at concert A = 440 would clash with them; this way written D4 sings with string «ре» (244 Hz).
 * No instrument strings → equal temperament, A4 = 440.
 */
export function voiceHz(pitchMidi: number, instrument: Instrument): number {
  let ref: { writtenMidi: number; hz: number } = { writtenMidi: 69, hz: 440 };
  let best = Infinity;
  for (const s of instrument.strings) {
    const d = Math.abs(s.writtenMidi - pitchMidi);
    if (d < best) [best, ref] = [d, s];
  }
  return ref.hz * Math.pow(2, (pitchMidi - ref.writtenMidi) / 12);
}

/**
 * Walks composition time from `p` for `travel` composition seconds (= rate × block duration), emitting every
 * action whose position lies in the half-open range covered, wrapping at loopTo and stopping at `ev.end`.
 * Returns the position after the block; the caller passes it back as the next block's `p`, so consecutive
 * blocks cover touching ranges and no event is played twice or skipped. `beatPeriod` 0 = metronome off.
 *
 * Built by a factory so the helpers are created once, not per audio block (no garbage on the audio thread).
 */
export type WindowBlock = (
  rule: BlockRule,
  p: number,
  travel: number,
  ev: EventTable,
  beatPeriod: number,
  sink: BlockSink,
) => number;

export function createWindower(): WindowBlock {
  const lowerBound = (a: Float64Array, x: number): number => {
    let lo = 0;
    let hi = a.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (a[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  // Every action with position in [a, b) is emitted at travel u0 + (position - a).
  const span = (
    ev: EventTable,
    beatPeriod: number,
    sink: BlockSink,
    a: number,
    b: number,
    u0: number,
  ): void => {
    if (!(b > a)) return;
    for (let i = lowerBound(ev.on, a); i < ev.on.length && ev.on[i] < b; i++)
      sink.pluck(i, u0 + ev.on[i] - a);
    for (let j = lowerBound(ev.offT, a); j < ev.offT.length && ev.offT[j] < b; j++) {
      sink.damp(ev.offIdx[j], u0 + ev.offT[j] - a);
    }
    const m = ev.melody;
    for (let i = lowerBound(m.on, a); i < m.on.length && m.on[i] < b; i++) sink.voiceOn(i, u0 + m.on[i] - a);
    for (let j = lowerBound(m.offT, a); j < m.offT.length && m.offT[j] < b; j++) {
      sink.voiceOff(m.offIdx[j], u0 + m.offT[j] - a);
    }
    if (beatPeriod > 0) {
      let k = Math.ceil(a / beatPeriod);
      if ((k - 1) * beatPeriod >= a) k--;
      if (k * beatPeriod < a) k++;
      for (let beat = k * beatPeriod; beat < b; beat = ++k * beatPeriod) sink.click(u0 + beat - a);
    }
  };

  return (rule, p, travel, ev, beatPeriod, sink) => {
    if (!(rule.rate > 0) || !(travel > 0)) return p;
    let u = 0;
    for (let guard = 0; guard < 10000; guard++) {
      const left = travel - u;
      if (rule.loopTo > rule.loopFrom && p < rule.loopTo) {
        const toWrap = rule.loopTo - p;
        if (toWrap <= left) {
          span(ev, beatPeriod, sink, p, rule.loopTo, u);
          u += toWrap;
          sink.wrap(u);
          p = rule.loopFrom;
          continue;
        }
      } else if (ev.end - p <= left) {
        if (p < ev.end) span(ev, beatPeriod, sink, p, ev.end, u);
        sink.end(u + Math.max(0, ev.end - p));
        return Math.max(p, ev.end);
      }
      span(ev, beatPeriod, sink, p, p + left, u);
      return p + left;
    }
    return p;
  };
}

export const windowBlock: WindowBlock = createWindower();
