/**
 * Messages between Transport (main thread) and the worklet. Types only — the worklet side cannot import values.
 *
 *   main → worklet  load       strings' Hz + the EventTable + beat period        (on Transport.load)
 *                   segment    "from context time t0: position p0, rate, loop"  (play/pause/seek/tempo/loop)
 *                   metronome  on/off
 *   worklet → main  ended      the piece reached its end (no loop) under segment `gen`
 */
import type { EventTable } from '../schedule/window';

export const PROCESSOR_NAME = 'bandura-playback';

export interface LoadMessage {
  type: 'load';
  hz: Float64Array;
  table: EventTable;
  /** Composition seconds per ♩ (60 / tempoBpm). */
  beatPeriod: number;
}

export interface SegmentMessage {
  type: 'segment';
  /** Increases with every segment; `ended` echoes it so stale reports are ignored. */
  gen: number;
  /** Context time; -Infinity = apply at once. */
  t0: number;
  p0: number;
  rate: number;
  loopFrom: number;
  loopTo: number;
  /** Damp all ringing strings when the segment starts (pause, seek, load). */
  damp: boolean;
}

export interface MetronomeMessage {
  type: 'metronome';
  on: boolean;
}

export type ToWorklet = LoadMessage | SegmentMessage | MetronomeMessage;

export interface EndedMessage {
  type: 'ended';
  gen: number;
  /** Context time at which the position reached the end. */
  t: number;
}

export type FromWorklet = EndedMessage;
