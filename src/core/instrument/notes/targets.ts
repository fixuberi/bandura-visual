import type { InstrumentDef } from '../model';
import { circularMedianCents, equalTemperedHz } from './suggest';

/**
 * What every string of a bandura should sound at (T2, BV-16): equal temperament of its written note at the bandura's
 * transposition, moved by ONE offset for the whole instrument, so octaves and chords stay in tune with each other.
 *   referenceHz          ET + transposition + offset: what the wizard stores (W3 / W10) and the tuner aims at
 *   etOffsetCents        the bandura's offset: circular median (S2) of its stored references vs ET
 *   tunerTargets         per string, in order: written / sounding note and the target Hz
 *   normalizeReferences  the def with every `referenceHz` set to its target (preset «Моя бандура», library v6, T2b)
 * No preset is imported here: presets/my-bandura.ts is built with `normalizeReferences`.
 */

/** `equalTemperedHz(writtenMidi, transposition)` moved by `offsetCents`. */
export function referenceHz(writtenMidi: number, transposition: number, offsetCents: number): number {
  return equalTemperedHz(writtenMidi, transposition) * 2 ** (offsetCents / 1200);
}

/** The bandura's detune vs equal temperament, cents in [−50, 50), 0.1-cent grid: S2 over `referenceHz` vs ET(written, T). */
export function etOffsetCents(def: InstrumentDef): number {
  return circularMedianCents(def.strings.map((s) => 1200 * Math.log2(s.referenceHz / equalTemperedHz(s.writtenMidi, def.transposition))));
}

export interface TunerTarget {
  readonly order: number;
  readonly name: string;
  readonly writtenMidi: number;
  /** writtenMidi + transposition. */
  readonly soundingMidi: number;
  /** `referenceHz(writtenMidi, transposition, etOffsetCents(def))`. */
  readonly targetHz: number;
}

/** One target per string, bass → treble (by `order`). */
export function tunerTargets(def: InstrumentDef): TunerTarget[] {
  const offset = etOffsetCents(def);
  const t = def.transposition;
  return [...def.strings]
    .sort((a, b) => a.order - b.order)
    .map(({ order, name, writtenMidi }) => ({ order, name, writtenMidi, soundingMidi: writtenMidi + t, targetHz: referenceHz(writtenMidi, t, offset) }));
}

/** The same def (strings in its own order, other fields kept) with every `referenceHz` := its target. Pure. */
export function normalizeReferences(def: InstrumentDef): InstrumentDef {
  const offset = etOffsetCents(def);
  return { ...def, strings: def.strings.map((s) => ({ ...s, referenceHz: referenceHz(s.writtenMidi, def.transposition, offset) })) };
}
