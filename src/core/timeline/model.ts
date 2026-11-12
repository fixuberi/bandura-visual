import type { Hand, Note } from '../score';

/** One pluck: string `stringId` sounds from tOn to tOff (seconds at 100 % tempo). */
export interface StringEvent {
  stringId: string;
  noteId: string;
  tOn: number;
  tOff: number;
  hand?: Hand;
  grace: boolean;
}

/** One voice note (F16): sounds on the sopilka from tOn to tOff (seconds at 100 % tempo), written pitch. */
export interface MelodyEvent {
  noteId: string;
  pitchMidi: number;
  tOn: number;
  tOff: number;
}

/** All the renderer and the player need. Tempo 25–150 % scales these times; it does not rebuild. */
export interface Timeline {
  /** Sorted by tOn, then string order. */
  events: StringEvent[];
  /** Bandura notes with no string on this instrument (chromatic, out of range). */
  missing: Note[];
  /** Voice part notes, sorted by tOn then pitch. Never on strings, never in `missing`. */
  melody: MelodyEvent[];
  /** Start second of each Score system. */
  systemTimes: number[];
  /** Seconds. */
  duration: number;
}
