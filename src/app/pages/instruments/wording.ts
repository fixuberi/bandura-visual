import type { BanduraState } from '../../../core/library';
import { formatDate } from '../../library/wording';
import type { ConfirmRequest } from '../../ui/confirm/confirm';

/** Ukrainian wording of the «Інструменти» page: meta line, plural forms, note names, Hz and cents. */

/** A measured string further than this from its preset Hz is shown in red (I7). The dialog keeps its own ±100. */
export const DEVIATION_LIMIT_CENTS = 15;

const MINUS = '−';

/** Pitch classes from C, Ukrainian solfège, lowercase (as the wireframe's «Звучить»). */
const PITCH_CLASS = ['до', 'до♯', 'ре', 'мі♭', 'мі', 'фа', 'фа♯', 'соль', 'соль♯', 'ля', 'сі♭', 'сі'];

/** «1 струна», «3 струни», «21 струна». */
export function stringsLabel(n: number): string {
  return `${n} ${plural(n, 'струна', 'струни', 'струн')}`;
}

/** «стрій −3 півтони», «стрій 0 півтонів», «стрій +1 півтон». */
export function transpositionLabel(t: number): string {
  return `стрій ${signed(t)} ${semitonesWord(t)}`;
}

/** The unit after a transposition: «півтон» (±1), «півтони» (±3), «півтонів» (0, ±5). */
export function semitonesWord(t: number): string {
  return plural(Math.abs(t), 'півтон', 'півтони', 'півтонів');
}

/** A whole number with its sign and a real minus: «−3», «0», «+2». */
export function signedLabel(n: number): string {
  return signed(n);
}

/** MIDI → «фа♯4» (scientific octave: 60 = «до4»). */
export function midiLabel(midi: number): string {
  return `${PITCH_CLASS[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** 1200·log2(measured / reference). */
export function deviationCents(measured: number, reference: number): number {
  return 1200 * Math.log2(measured / reference);
}

/** Cents rounded, with a sign: «+3», «−18», «0». */
export function centsLabel(cents: number): string {
  return signed(Math.round(cents));
}

/** Hz with one decimal and a comma (as the wizard): «368,0»; null → «—». */
export function hzLabel(hz: number | null): string {
  return hz === null ? '—' : hz.toFixed(1).replace('.', ',');
}

/** ms → «14.12.2026» (local date, no time). */
export function formatDay(ms: number): string {
  return formatDate(ms).split(' ')[0];
}

/** I14: «21 струна · стрій −3 півтони · калібрування 14.12.2026» / «… · не відкалібрована». */
export function metaLine({ def, current }: BanduraState): string {
  const calibration = current ? `калібрування ${formatDay(current.createdAt)}` : 'не відкалібрована';
  return `${stringsLabel(def.strings.length)} · ${transpositionLabel(def.transposition)} · ${calibration}`;
}

/** «Калібрувати» for a bandura without a calibration, «Перекалібрувати» once it has one. */
export function calibrateLabel({ current }: BanduraState): string {
  return current ? 'Перекалібрувати' : 'Калібрувати';
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `${MINUS}${-n}` : '0';
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
}

/** W10 / I4: the question before deleting `b`; for the active one also which bandura becomes active (the oldest other). */
export function deleteQuestion(b: BanduraState, banduras: readonly BanduraState[], activeId: string): ConfirmRequest {
  const next = b.def.id === activeId ? banduras.find((x) => x.def.id !== b.def.id) : undefined;
  return {
    title: `Видалити бандуру «${b.def.name}»?`,
    detail: `Разом з історією калібрувань. Композиції лишаються в бібліотеці й гратимуть на іншій бандурі.${next ? ` Активною стане «${next.def.name}».` : ''}`,
    ok: 'Видалити',
    danger: true,
  };
}

/** Cents with one decimal, a comma and a real minus, as the tuner shows them: «−4,7», «+12,0», «0,0». */
export function centsDecimalLabel(cents: number): string {
  const r = Math.round(cents * 10) / 10;
  const body = Math.abs(r).toFixed(1).replace('.', ',');
  return r === 0 ? body : `${r < 0 ? MINUS : '+'}${body}`;
}
