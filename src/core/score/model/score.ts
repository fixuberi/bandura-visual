import type { Fraction } from './fraction';

/** Which hand plucks the note (O5). Absent = unknown, the UI shows no hand colour. */
export type Hand = 'L' | 'R';

export type PartRole = 'voice' | 'bandura';
export type Staff = 'treble' | 'bass';
/** `recording`: the user's own playing transcribed (F15, free time at 60 BPM); `audio`: someone else's recording (v1). */
export type ScoreSource = 'musicxml' | 'midi' | 'omr' | 'recording' | 'audio';
export type Step = 'C' | 'D' | 'E' | 'F' | 'G' | 'A' | 'B';

/** How the note is written (D, B♭…). MIDI numbers lose this; export needs it. */
export interface Spelling {
  step: Step;
  /** Semitones: −1 = ♭, +1 = ♯. */
  alter: number;
  octave: number;
}

/** A composition. Time is musical (quarters, exact fractions); seconds exist only in Timeline. */
export interface Score {
  id: string;
  title: string;
  /** Quarter notes per minute at 100 % tempo. */
  tempoBpm: number;
  /** Optional: the bandura scans have no bars or time signature (O1). */
  timeSigs?: TimeSig[];
  /** Lines of notes in playback order; the loop/sync unit (O1, O7). Never empty. */
  systems: System[];
  parts: Part[];
  /** Linear (repeats already expanded), sorted by start. */
  notes: Note[];
  source: ScoreSource;
  /** Server revision (Library, M2). */
  rev?: number;
}

export interface TimeSig {
  start: Fraction;
  beats: number;
  beatType: number;
}

export interface System {
  index: number;
  /** 1-based page of the source. */
  page: number;
  start: Fraction;
  end: Fraction;
}

export interface Part {
  id: string;
  name?: string;
  role: PartRole;
}

export interface Note {
  id: string;
  partId: string;
  staff: Staff;
  voice: number;
  /** Written pitch; the string is chosen by this number (O15). */
  pitchMidi: number;
  spelling: Spelling;
  /** Quarters from the start of the piece. A grace note has the start of its main note. */
  start: Fraction;
  /** Quarters. 0 for grace notes. */
  duration: Fraction;
  /** Grace notes before a main note (O10): `index` is 0-based; chord graces share an index. */
  grace?: { group: string; index: number };
  /** Combined time-modification, e.g. 3:2 triplet, 5:4 quintuplet, 9:4 nested triplet. */
  tuplet?: { actual: number; normal: number };
  hand?: Hand;
  /** Explicit string id; beats `mapPitch` (F5 duplicates choice). */
  stringOverride?: string;
  /** Where the note is on the scan (OMR, M3b). */
  scanBox?: { page: number; bbox: [number, number, number, number] };
  /** Lyric syllable (voice parts). Kept so export can mark the part as voice again. */
  lyric?: string;
}

/** Tempo when the source has none (MusicXML / MIDI default). */
export const DEFAULT_TEMPO = 120;

export const newId = (): string =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
