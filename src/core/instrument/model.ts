export type StringGroup = 'bunty' | 'pidbasky' | 'prystrunky';

/** A string drawn as a straight line on the bandura SVG (viewBox units). */
export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/** One string as a bandura stores it: what it is called, which written note it plays, what it should sound at. */
export interface StringSpec {
  /** 1-based, bass → treble. Fixes id, group and geometry (layout.ts). */
  order: number;
  /** Ukrainian name: «Ре», «соль», «сі♭». */
  name: string;
  /** MIDI number of the written note this string plays (O15: match by number, not by spelling). */
  writtenMidi: number;
  /** What the string should sound at: the reference for calibration and the tuner, and what plays when uncalibrated. */
  referenceHz: number;
}

/** A bandura as stored (library row, worker job): plain JSON-safe data. Always 21 strings (D39), see `checkInstrument`. */
export interface InstrumentDef {
  id: string;
  name: string;
  /** Whole semitones, written → sounding (N5): «Моя бандура» = −3. Finer offsets live in `referenceHz` / calibration. */
  transposition: number;
  strings: StringSpec[];
}

/** A playable string: the stored spec + its place in the layout + what it sounds at now. */
export interface StringDef extends StringSpec {
  /** Always `s${order}`: stored overrides and calibrations refer to strings by this id (critic #8). */
  id: string;
  group: StringGroup;
  /** What sounds (synth, `mapFrequency`): the active calibration's measured Hz, else `referenceHz` (D32). */
  hz: number;
  geometry: Line;
}

/**
 * The part of a calibration that `createInstrument` needs: measured Hz per string id. Structural on purpose, so
 * core/instrument does not import core/recognition (a `RecordingCalibration` fits as it is).
 */
export interface Tuning {
  readonly instrumentId: string;
  readonly strings: readonly { readonly stringId: string; readonly hz: number }[];
}
