import { noteName, STRING_COUNT, type InstrumentDef, type StringSpec } from '../../instrument';
import { calibrationFromStrings, type RecordingCalibration } from '../../recognition/recording';
import type { WizardInput, WizardTable } from '../index';

/**
 * What «Зберегти» stores (X4, X5): the def from the table, and its calibration from the takes against that def.
 *   new            `id` and `name`, the wizard's T; per string its note («Ре», «соль» … by `noteName`) and referenceHz
 *   recalibration  the stored id; an unchanged string (same note and reference) keeps its stored spec, name included
 *                  (W10); a changed one gets `noteName` and its new reference
 * Throws (Ukrainian) while a string is not measured or a note problem is left: the service only calls it when
 * «Зберегти» is enabled.
 */
export function wizardBandura(
  input: WizardInput,
  table: WizardTable,
  id: string,
  name: string,
): { def: InstrumentDef; calibration: RecordingCalibration } {
  if (table.measured !== STRING_COUNT) throw new Error(`Виміряно ${table.measured} з ${STRING_COUNT} струн.`);
  if (table.problems.length) throw new Error(table.problems[0].message);
  const strings = table.rows.map((r): StringSpec => {
    const old = input.stored?.strings.find((s) => s.order === r.order);
    return old && old.writtenMidi === r.note && old.referenceHz === r.referenceHz
      ? { ...old }
      : { order: r.order, name: noteName(r.note), writtenMidi: r.note, referenceHz: r.referenceHz };
  });
  const def: InstrumentDef = { id: input.stored?.id ?? id, name: name.trim(), transposition: input.transposition, strings };
  const measured = input.takes.map((t) => (t?.result.kind === 'ok' ? t.result : null));
  return { def, calibration: calibrationFromStrings(def, measured) };
}
