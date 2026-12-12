import type { VersionReason } from '../../../core/library';
import type { ScoreSource } from '../../../core/score';

/** Ukrainian wording of the «Бібліотека» panel. */
export const SOURCE_LABEL: Record<ScoreSource, string> = { musicxml: 'MusicXML', midi: 'MIDI', omr: 'скан', recording: 'запис', audio: 'аудіо' };

export const REASON_LABEL: Record<VersionReason, string> = {
  create: 'перша версія',
  auto: 'автозбереження',
  manual: 'збережено вручну',
  'before-edit': 'перед правками',
  'before-restore': 'перед відновленням',
};

/** «1 сторінка», «3 сторінки», «7 сторінок». */
export function pagesLabel(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word = mod10 === 1 && mod100 !== 11 ? 'сторінка' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'сторінки' : 'сторінок';
  return `${n} ${word}`;
}

/** ms → «12.11.2026 14:05» (local time). */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
