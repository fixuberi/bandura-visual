import type { Transaction } from 'dexie';
import { normalizeReferences } from '../../../instrument';
import type { InstrumentRow } from '../../model/records';

/** Below this, a reference "did not move" (float noise of recomputing ET + T + offset). */
const SAME_CENTS = 1e-6;

/**
 * Stored references become ET + transposition + the bandura's offset (v6, BV-16 T2b), so the strings table and the
 * tuner agree and octaves stay in tune. Before, «Моя бандура» kept the PRD's measured table (6–64 cents flat, uneven).
 * Every row, deleted ones too (a stored def follows one rule). A row whose references move gets them, rev+1 and
 * updatedAt; a row already normalized (wizard banduras) is not written. Calibrations are untouched: their `presetHz`
 * stays the reference of their time and `calibrationFits` (±50 cents) decides «інший стрій».
 * Only `tx.table(...)` — the app's table objects belong to the newest schema.
 */
export async function upgradeToNormalizedReferences(tx: Transaction, t: number): Promise<void> {
  await tx
    .table<InstrumentRow, string>('instruments')
    .toCollection()
    .modify((row) => {
      const { strings } = normalizeReferences(row); // same string order as the row
      if (!strings.some((s, i) => Math.abs(1200 * Math.log2(s.referenceHz / row.strings[i].referenceHz)) > SAME_CENTS)) return;
      row.strings = strings;
      row.rev += 1;
      row.updatedAt = t;
    });
}
