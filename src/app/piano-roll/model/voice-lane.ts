import type { MelodyEvent } from '../../../core/timeline';

export interface VoiceNote {
  /** Composition seconds at 100 % tempo. */
  t0: number;
  t1: number;
  pitchMidi: number;
}

/** The voice part for the lane above the roll: notes plus its own pitch axis (semitones, margin included). */
export interface VoiceLane {
  /** Sorted by t0. */
  notes: VoiceNote[];
  longest: number;
  duration: number;
  /** Axis range in MIDI semitones: melody range ± MARGIN. Always ≥ MIN_SPAN wide. */
  lowMidi: number;
  highMidi: number;
}

const MARGIN = 1;
const MIN_SPAN = 7;

export function buildVoiceLane(melody: readonly MelodyEvent[]): VoiceLane | null {
  if (melody.length === 0) return null;
  const notes = melody.map((m): VoiceNote => ({ t0: m.tOn, t1: m.tOff, pitchMidi: m.pitchMidi })).sort((a, b) => a.t0 - b.t0);
  let low = Math.min(...notes.map((n) => n.pitchMidi)) - MARGIN;
  let high = Math.max(...notes.map((n) => n.pitchMidi)) + MARGIN;
  const missing = MIN_SPAN - (high - low);
  if (missing > 0) {
    low -= Math.floor(missing / 2);
    high += Math.ceil(missing / 2);
  }
  return {
    notes,
    longest: notes.reduce((m, n) => Math.max(m, n.t1 - n.t0), 0),
    duration: notes.reduce((d, n) => Math.max(d, n.t1), 0),
    lowMidi: low,
    highMidi: high,
  };
}

/** Centre y of a pitch inside a lane at `top` with height `h`; higher pitch is higher on screen. */
export function pitchY(lane: VoiceLane, pitchMidi: number, top: number, h: number): number {
  const slot = h / (lane.highMidi - lane.lowMidi + 1);
  return top + (lane.highMidi - pitchMidi + 0.5) * slot;
}

export function pitchSlot(lane: VoiceLane, h: number): number {
  return h / (lane.highMidi - lane.lowMidi + 1);
}
