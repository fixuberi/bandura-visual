export type StringGroup = 'bunty' | 'pidbasky' | 'prystrunky';

/** A string drawn as a straight line on the bandura SVG (viewBox units). */
export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface StringDef {
  id: string;
  /** 1-based, bass → treble. */
  order: number;
  group: StringGroup;
  /** Ukrainian name: «Ре», «соль», «сі♭». */
  name: string;
  /** MIDI number of the written note this string plays (O15: match by number, not by spelling). */
  writtenMidi: number;
  /** Measured frequency: tuner, audio mapping, synthesis. */
  hz: number;
  geometry: Line;
}

/** Pure data: what a preset file contains. Any number of strings (O15). */
export interface InstrumentDef {
  id: string;
  name: string;
  strings: StringDef[];
}
