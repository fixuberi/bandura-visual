import { checkInstrument, stringId, STRING_COUNT, type InstrumentDef } from '../../../instrument';
import type { StringMeasurement } from './measure-string';
import { CALIBRATION_VERSION, checkCalibration, type CalibratedString, type RecordingCalibration } from './model';

/**
 * The wizard's calibration, built at «Зберегти» from the FINAL def (X4, critic #3): the notes and `referenceHz` are
 * only known once the table is done, so measuring (`measureString`, one take per string) and storing are apart.
 *   measured[i]   string of order i + 1, from its own take; every one present, one sample rate and grid for all
 *   presetHz      the string's `referenceHz` in `def`; `cents` = 1200·log2(hz / presetHz)
 *   onset         seconds into that string's take (X8), not into one shared take
 * Same format and version as `calibrateStrings`. The ±100-cent check does not apply: the user chose the notes.
 * Throws (Ukrainian) on a bad def or a missing / mismatched string.
 */
export function calibrationFromStrings(def: InstrumentDef, measured: readonly (StringMeasurement | null | undefined)[]): RecordingCalibration {
  checkInstrument(def);
  if (measured.length !== STRING_COUNT) throw new Error(`калібрування: потрібно ${STRING_COUNT} виміряних струн, а не ${measured.length}`);
  const missing = measured.flatMap((m, i) => (m?.kind === 'ok' ? [] : [i + 1]));
  if (missing.length) throw new Error(`калібрування: не виміряно струни ${missing.join(', ')}`);
  const all = measured as readonly StringMeasurement[];
  const { sampleRate, grid } = all[0];
  const size = all[0].template.length;
  const odd = all.flatMap((m, i) =>
    m.sampleRate === sampleRate && m.grid.hzStart === grid.hzStart && m.grid.hzStep === grid.hzStep && m.template.length === size ? [] : [i + 1],
  );
  if (odd.length) throw new Error(`калібрування: струни ${odd.join(', ')} записано з іншою частотою дискретизації — перезапишіть їх тим самим мікрофоном`);

  const byOrder = new Map(def.strings.map((s) => [s.order, s]));
  const strings = all.map((m, i): CalibratedString => {
    const presetHz = byOrder.get(i + 1)!.referenceHz;
    return { stringId: stringId(i + 1), order: i + 1, presetHz, hz: m.hz, cents: 1200 * Math.log2(m.hz / presetHz), onset: m.onset, template: [...m.template] };
  });
  return checkCalibration({ version: CALIBRATION_VERSION, instrumentId: def.id, sampleRate, grid: { hzStart: grid.hzStart, hzStep: grid.hzStep }, strings });
}
