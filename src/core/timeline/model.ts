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

/** All the renderer and the player need. Tempo 25–150 % scales these times; it does not rebuild. */
export interface Timeline {
  /** Sorted by tOn, then string order. */
  events: StringEvent[];
  /** Bandura notes with no string on this instrument (chromatic, out of range). */
  missing: Note[];
  /** Start second of each Score system. */
  systemTimes: number[];
  /** Seconds. */
  duration: number;
}
