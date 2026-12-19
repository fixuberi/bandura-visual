import { checkInstrument, stringId, STRING_COUNT, type InstrumentDef } from '../../../instrument';
import { templateAt, templateGrid } from './at-pluck';
import type { CalibrationResult } from './calibrate';
import type { StringMeasurement } from './measure-string';
import { CALIBRATION_VERSION, checkCalibration, templateValue, type CalibratedString, type RecordingCalibration } from './model';

/**
 * The wizard's calibration, built at «Зберегти» from the FINAL def (X4, critic #3): the notes and `referenceHz` are
 * only known once the table is done, so measuring (`measureString`, one take per string) and storing are apart.
 *   measured[i]   string of order i + 1, from its own take; every one present
 *   grid          the first take's sample rate and grid; a template from another rate (a file + mic takes, X12) is
 *                 interpolated onto it and re-normalised, as `templateMatrix` does for a recording
 *   presetHz      the string's `referenceHz` in `def`; `cents` = 1200·log2(hz / presetHz)
 *   onset         seconds into that string's take (X8), not into one shared take
 * Same format and version as `calibrateStrings`. The ±100-cent check does not apply: the user chose the notes.
 * Throws (Ukrainian) on a bad def or a missing string.
 */
export function calibrationFromStrings(def: InstrumentDef, measured: readonly (StringMeasurement | null | undefined)[]): RecordingCalibration {
  checkInstrument(def);
  if (measured.length !== STRING_COUNT) throw new Error(`калібрування: потрібно ${STRING_COUNT} виміряних струн, а не ${measured.length}`);
  const missing = measured.flatMap((m, i) => (m?.kind === 'ok' ? [] : [i + 1]));
  if (missing.length) throw new Error(`калібрування: не виміряно струни ${missing.join(', ')}`);
  const all = measured as readonly StringMeasurement[];
  const { sampleRate, grid } = all[0];
  const size = all[0].template.length;

  const byOrder = new Map(def.strings.map((s) => [s.order, s]));
  const strings = all.map((m, i): CalibratedString => {
    const presetHz = byOrder.get(i + 1)!.referenceHz;
    return { stringId: stringId(i + 1), order: i + 1, presetHz, hz: m.hz, cents: 1200 * Math.log2(m.hz / presetHz), onset: m.onset, template: onGrid(m, grid, size) };
  });
  return checkCalibration({ version: CALIBRATION_VERSION, instrumentId: def.id, sampleRate, grid: { hzStart: grid.hzStart, hzStep: grid.hzStep }, strings });
}

/**
 * The wizard's «Заповнити з запису 1 → 21» (W9): the rows of a `calibrateStrings` result on take `x` as per-string
 * measurements, so they mix with single-string takes. Only rows the one-take checks accept (`ok`: a pluck found,
 * within ±100 cents of the reference, rising) are measured; the rest are null. Templates as `calibrateStrings`
 * makes them (`templateAt` at the ms-rounded onset).
 */
export function oneTakeStrings(x: Float32Array, sampleRate: number, result: CalibrationResult): (StringMeasurement | null)[] {
  const grid = templateGrid(sampleRate);
  return result.strings.map((s) =>
    s.ok && s.hz !== null && s.onset !== null
      ? { kind: 'ok', onset: s.onset, hz: s.hz, template: templateAt(x, sampleRate, s.onset), grid, sampleRate }
      : null,
  );
}

/** `m.template` on `grid` with `size` bins: as is when the grids match, else interpolated and L2-normalised (X12). */
function onGrid(m: StringMeasurement, grid: StringMeasurement['grid'], size: number): number[] {
  if (m.grid.hzStart === grid.hzStart && m.grid.hzStep === grid.hzStep && m.template.length === size) return [...m.template];
  const out = Array.from({ length: size }, (_, k) => templateValue(m.template, (grid.hzStart + k * grid.hzStep - m.grid.hzStart) / m.grid.hzStep));
  const norm = Math.sqrt(out.reduce((s, v) => s + v * v, 0)) || 1;
  return out.map((v) => v / norm);
}
