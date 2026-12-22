import { MY_BANDURA, equalTemperedHz, type InstrumentDef } from '../../core/instrument';
import type { Library } from '../../core/library';
import { CALIBRATION_VERSION, type RecordingCalibration } from '../../core/recognition/recording';
import type { InstrumentSession } from '../instrument/instrument-session';

/**
 * Specs only: a second bandura — same notes as «Моя бандура», its own id, string names («ре·2») and ET reference Hz
 * (N2), so a switch shows in names and Hz but not in which notes have a string.
 */
export function otherBandura(over: Partial<InstrumentDef> = {}): InstrumentDef {
  return {
    ...MY_BANDURA,
    id: 'druha',
    name: 'Друга',
    strings: MY_BANDURA.strings.map((s) => ({ ...s, name: `${s.name}·2`, referenceHz: equalTemperedHz(s.writtenMidi, MY_BANDURA.transposition) })),
    ...over,
  };
}

/** Specs only: a valid calibration of `def` whose measured Hz are its reference Hz × `ratio` (tiny flat templates). */
export function fakeCalibration(def: InstrumentDef, ratio = 1.01): RecordingCalibration {
  return {
    version: CALIBRATION_VERSION,
    instrumentId: def.id,
    sampleRate: 48000,
    grid: { hzStart: 0, hzStep: 1 },
    strings: def.strings.map((s) => ({
      stringId: `s${s.order}`,
      order: s.order,
      presetHz: s.referenceHz,
      hz: s.referenceHz * ratio,
      cents: 1200 * Math.log2(ratio),
      onset: s.order * 3,
      template: [1, 0],
    })),
  };
}

/**
 * Specs only: saves `otherBandura(over)` strictly after «Моя бандура» (seeded when the database opens), so «Моя бандура»
 * stays the oldest — the default active one and the first in `banduras()` — instead of tying on `createdAt`.
 */
export async function saveOtherBandura(library: Library, over: Partial<InstrumentDef> = {}): Promise<InstrumentDef> {
  await library.instruments();
  await nextMillisecond();
  const def = otherBandura(over);
  await library.saveInstrument(def);
  return def;
}

/** Specs only: waits until `Date.now()` has moved on, so the next stored row is strictly newer (no `createdAt` tie). */
export async function nextMillisecond(): Promise<void> {
  const t = Date.now();
  while (Date.now() === t) await new Promise((r) => setTimeout(r, 1));
}

/**
 * Specs only: stores `cal` for `cal.instrumentId` through the library, then re-reads the session (setActive of the
 * current active id), so the active bandura stays the same and a calibration of the active one plays.
 */
export async function saveCalibrationFor(library: Library, instruments: InstrumentSession, cal: RecordingCalibration, name: string): Promise<void> {
  await library.saveCalibration(cal, name);
  await instruments.setActive(instruments.activeId());
}
