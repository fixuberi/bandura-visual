import type { Transaction } from 'dexie';
import { MY_BANDURA } from '../../../instrument';
import { newInstrumentRow } from '../../instruments/rules';
import type { CalibrationRow, InstrumentRow } from '../../model/records';

/**
 * Banduras become rows (v5, BV-30). «Моя бандура» (`MY_BANDURA`, id `my-bandura`) is seeded exactly ONCE per database:
 * by this upgrade for a database that existed before v5, by `seedInstruments` from `on('populate')` for a new one.
 * Never "when the table is empty" later: no banduras is a real state (BV-33 wizard, critic #6). The fixed id keeps the
 * existing calibrations linked and lets sync merge the seed of two devices.
 * Only `tx.table(...)` — the app's table objects belong to the newest schema.
 */
export async function upgradeToInstruments(tx: Transaction, t: number): Promise<void> {
  await seedInstruments(tx, t);
  // Calibrations get the sync fields (critic #9).
  await tx
    .table<Partial<CalibrationRow>, string>('calibrations')
    .toCollection()
    .modify((c) => {
      c.rev ??= 1;
      c.deletedAt ??= null;
    });
}

/** Adds the «Моя бандура» row. Called only inside the version-change transaction (upgrade / populate). */
export async function seedInstruments(tx: Transaction, t: number): Promise<void> {
  await tx.table<InstrumentRow, string>('instruments').put(newInstrumentRow(MY_BANDURA, t));
}
