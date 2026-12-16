import { STRING_COUNT } from './layout';
import type { InstrumentDef } from './model';

/**
 * Throws (Ukrainian) unless `def` is a bandura this code can play (critic #12): a name, 21 strings with orders
 * exactly 1…21, integer written notes with no note on two strings (else `mapPitch` would silently pick one), an
 * integer transposition (N5), a finite positive `referenceHz` per string. Returns `def` unchanged.
 */
export function checkInstrument(def: InstrumentDef): InstrumentDef {
  if (!def || typeof def !== 'object') throw new Error('бандура: порожні дані');
  if (typeof def.id !== 'string' || !def.id) throw new Error('бандура: немає ідентифікатора');
  if (typeof def.name !== 'string' || !def.name.trim()) throw new Error('бандура: немає назви');
  if (!Number.isInteger(def.transposition)) throw new Error('бандура: транспозиція має бути цілим числом півтонів');
  if (!Array.isArray(def.strings) || def.strings.length !== STRING_COUNT) {
    throw new Error(`бандура: має бути ${STRING_COUNT} струна, а не ${Array.isArray(def.strings) ? def.strings.length : 0}`);
  }
  const orders = def.strings.map((s) => s?.order).sort((a, b) => a - b);
  if (orders.some((o, i) => o !== i + 1)) throw new Error(`бандура: номери струн мають бути 1…${STRING_COUNT}, кожен один раз`);

  const byMidi = new Map<number, number>();
  for (const s of def.strings) {
    if (!Number.isInteger(s.writtenMidi)) throw new Error(`бандура: струна ${s.order} без ноти`);
    const other = byMidi.get(s.writtenMidi);
    if (other !== undefined) throw new Error(`бандура: струни ${Math.min(other, s.order)} і ${Math.max(other, s.order)} мають однакову ноту`);
    byMidi.set(s.writtenMidi, s.order);
    if (!(Number.isFinite(s.referenceHz) && s.referenceHz > 0)) throw new Error(`бандура: струна ${s.order} без частоти`);
  }
  return def;
}
