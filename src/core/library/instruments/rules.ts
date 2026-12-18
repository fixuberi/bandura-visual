import type { InstrumentDef } from '../../instrument';
import type { RecordingCalibration } from '../../recognition/recording';
import type { CalibrationRow, InstrumentInfo, InstrumentRow } from '../model/records';

/** The stored def fields only (a caller's object may carry more, e.g. an `Instrument` or an `InstrumentInfo`). */
export function storedDef(def: InstrumentDef): InstrumentDef {
  return {
    id: def.id,
    name: def.name.trim(),
    transposition: def.transposition,
    strings: def.strings.map(({ order, name, writtenMidi, referenceHz }) => ({ order, name, writtenMidi, referenceHz })),
  };
}

/** A new bandura row: rev 1, not deleted, the newest calibration plays. */
export function newInstrumentRow(def: InstrumentDef, t: number): InstrumentRow {
  return { ...storedDef(def), createdAt: t, updatedAt: t, rev: 1, deletedAt: null, activeCalibrationId: null };
}

export function instrumentInfo(r: InstrumentRow): InstrumentInfo {
  return { ...storedDef(r), createdAt: r.createdAt, updatedAt: r.updatedAt };
}

/** Not deleted, oldest first (ties by id, so the order is stable). */
export function activeInstruments(rows: readonly InstrumentRow[]): InstrumentRow[] {
  return rows.filter((r) => r.deletedAt === null).sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
}

/** Not deleted, newest first. */
export function activeCalibrations(rows: readonly CalibrationRow[]): CalibrationRow[] {
  return rows.filter((r) => r.deletedAt === null).sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * The calibration that plays on `instrument`, among its calibration rows: the pinned one (`activeCalibrationId`) if it
 * is there and not deleted, else the newest not deleted; none → undefined.
 */
export function pickCalibration(instrument: InstrumentRow, rows: readonly CalibrationRow[]): CalibrationRow | undefined {
  const live = activeCalibrations(rows.filter((r) => r.instrumentId === instrument.id));
  return live.find((r) => r.id === instrument.activeCalibrationId) ?? live[0];
}

/** W12: a calibration fits a bandura while every string's `presetHz` is within this many cents of its current `referenceHz`. */
export const FIT_CENTS = 50;

/**
 * Does `calibration` still describe `def`? Every stored string (matched by `order`) needs `presetHz` within ±50 cents of
 * the def's current `referenceHz` for that string; a string the def does not have does not fit. Pure, no schema change:
 * a calibration's `presetHz` is the `referenceHz` of the time it was made.
 */
export function calibrationFits(def: InstrumentDef, calibration: RecordingCalibration): boolean {
  const reference = new Map(def.strings.map((s) => [s.order, s.referenceHz]));
  return calibration.strings.every((s) => {
    const hz = reference.get(s.order);
    return hz !== undefined && Math.abs(1200 * Math.log2(s.presetHz / hz)) <= FIT_CENTS;
  });
}
