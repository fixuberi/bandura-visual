/**
 * core/instrument — what a bandura is, and how its stored data becomes playable.
 *
 * A bandura is DATA. Three parts meet in `createInstrument(def, calibration?)`:
 *
 *   InstrumentDef (model.ts)  what is stored per bandura (library row, worker job): id, name, transposition (whole
 *                             semitones, written → sounding), 21 strings { order, name, writtenMidi, referenceHz }.
 *                             Every stored `referenceHz` = ET + transposition + ONE offset per bandura (T2): «Моя бандура»
 *                             = presets/my-bandura.ts (its PRD table, `MY_BANDURA_MEASURED`, normalized: offset −16.4 c);
 *                             a bandura made in the wizard: the take's offset (W3; recalibration W10). Checked by
 *                             `checkInstrument` (check.ts): 21 strings, orders 1…21, unique notes, integer transposition.
 *   layout.ts                 the same for every bandura (D39), never stored: order → id `s${order}`, group, geometry.
 *   calibration (Tuning)      the active calibration of THIS bandura: measured Hz per string id.
 *
 * Two Hz per string, on purpose (critic #1):
 *   referenceHz — what the string should sound at. Calibration (its search window, ±100-cent check, cents) and the
 *                 tuner measure against it, so a recalibration never drifts with the previous one.
 *   hz          — what sounds: the calibration's measured Hz when the calibration is for this bandura and has that
 *                 string, else referenceHz (D32, N9). Synth, voice tuning and `mapFrequency` use it.
 *
 * The Instrument adds two lookups:
 *   mapPitch(midi)   — notation → string: exact match on the written MIDI number (O15, PRD Q2g: "play what is
 *                      written"). Chromatic notes the bandura lacks → null (Timeline `missing`).
 *   mapFrequency(hz) — audio → string: nearest sounding Hz within ±50 cents, else null (transcription).
 *
 * notes/ answers «which written note is this pitch?»: `noteName` (Ukrainian pitch class, `spell()` spelling),
 *   `equalTemperedHz` (A4 = 440, sounding = written + transposition) and `suggestNote(s)`: nearest written note per
 *   measured Hz, after taking off the whole take's detune (circular median). Plain Hz in, no Instrument (calibration, wizard).
 *   notes/targets.ts — what a string should sound at (T2): `referenceHz` (ET + transposition + offset, W3),
 *   `etOffsetCents(def)` (the bandura's offset: S2 circular median of its references vs ET, `circularMedianCents`),
 *   `tunerTargets(def)` (per string: written / sounding note, target Hz — the tuner's targets, BV-16) and
 *   `normalizeReferences(def)` (every reference := its target; the preset and the library's v6 upgrade, T2b).
 *   For the bandura wizard: `layoutPrior` (where to search a string before its note is set, X1) in notes/reference.ts;
 *   `checkNotes` (notes/check.ts): a row of 21 notes is set, in range, unique and rising — stricter than
 *   `checkInstrument`, which also runs on every stored row.
 *
 * Written note and real pitch differ on purpose: «Моя бандура» sounds ~a minor third below the names (PRD §3).
 */
import { checkInstrument } from './check';
import { LAYOUT } from './layout';
import type { InstrumentDef, StringDef, Tuning } from './model';

export type { InstrumentDef, Line, StringDef, StringGroup, StringSpec, Tuning } from './model';
export { LAYOUT, STRING_COUNT, stringId, type StringPlace } from './layout';
export { checkInstrument } from './check';
export { MY_BANDURA, MY_BANDURA_MEASURED } from './presets/my-bandura';
export { noteName } from './notes/names';
export { equalTemperedHz, suggestNote, suggestNotes, type SuggestedNote, type SuggestedString, type Suggestions } from './notes/suggest';
export { layoutPrior } from './notes/reference';
export { etOffsetCents, normalizeReferences, referenceHz, tunerTargets, type TunerTarget } from './notes/targets';
export { checkNotes, NOTE_MAX, NOTE_MIN, type NoteProblem } from './notes/check';

export interface Instrument {
  readonly id: string;
  readonly name: string;
  /** Whole semitones, written → sounding. */
  readonly transposition: number;
  /** In order, bass → treble. */
  readonly strings: readonly StringDef[];
  mapPitch(midi: number): StringDef | null;
  mapFrequency(hz: number): StringDef | null;
}

/** Max distance for `mapFrequency`, in cents. */
const FREQ_TOLERANCE_CENTS = 50;

/** Throws (Ukrainian, `checkInstrument`) on a def that is not a valid 21-string bandura. */
export function createInstrument(def: InstrumentDef, calibration?: Tuning | null): Instrument {
  checkInstrument(def);
  const measured = new Map<string, number>();
  if (calibration && calibration.instrumentId === def.id) {
    for (const s of calibration.strings) if (Number.isFinite(s.hz) && s.hz > 0) measured.set(s.stringId, s.hz);
  }
  const strings = [...def.strings]
    .sort((a, b) => a.order - b.order)
    .map((s): StringDef => {
      const { id, group, geometry } = LAYOUT[s.order - 1];
      return { id, order: s.order, group, name: s.name, writtenMidi: s.writtenMidi, referenceHz: s.referenceHz, hz: measured.get(id) ?? s.referenceHz, geometry };
    });
  const byMidi = new Map(strings.map((s) => [s.writtenMidi, s]));

  return {
    id: def.id,
    name: def.name,
    transposition: def.transposition,
    strings,
    mapPitch: (midi) => byMidi.get(midi) ?? null,
    mapFrequency: (hz) => {
      if (!(hz > 0)) return null;
      let best: StringDef | null = null;
      let bestCents = Infinity;
      for (const s of strings) {
        const cents = Math.abs(1200 * Math.log2(hz / s.hz));
        if (cents < bestCents) [best, bestCents] = [s, cents];
      }
      return bestCents <= FREQ_TOLERANCE_CENTS ? best : null;
    },
  };
}
