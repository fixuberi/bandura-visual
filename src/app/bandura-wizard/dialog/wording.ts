import type { InputDevice } from '../../../core/recording';
import { midiLabel } from '../../pages/instruments/wording';

/** Ukrainian wording of the wizard dialog that is more than a fixed label. */

/** W8: a note select offers MIDI 24–96 (the `checkNotes` range), spelled as the «Інструменти» page («соль3»). */
export const NOTE_OPTIONS: readonly { readonly midi: number; readonly label: string }[] = Array.from({ length: 96 - 24 + 1 }, (_, i) => ({
  midi: 24 + i,
  label: midiLabel(24 + i),
}));

/** '' = the system default; labels are empty until permission (X6), then «Мікрофон N» by position. */
export function deviceLabel(devices: readonly InputDevice[], deviceId: string): string {
  if (!deviceId) return 'Типовий пристрій';
  const i = devices.findIndex((d) => d.deviceId === deviceId);
  return i < 0 ? 'Типовий пристрій' : devices[i].label || `Мікрофон ${i + 1}`;
}

/**
 * W11: the one warning line of a recalibration whose notes or transposition differ from the stored ones; null when
 * nothing changed (a new name alone shows nothing).
 */
export function changedWarning(changed: { readonly orders: readonly number[]; readonly transposition: boolean } | null): string | null {
  if (!changed || (!changed.orders.length && !changed.transposition)) return null;
  const n = changed.orders.length;
  const what = [n ? `ноти (${n === 1 ? 'струна' : 'струни'} ${changed.orders.join(', ')})` : '', changed.transposition ? 'стрій' : ''].filter(Boolean);
  return `⚠ Змінено ${what.join(' і ')}. Композиції перерозкладуться за нотами; старі калібрування в історії стануть «інший стрій».`;
}
