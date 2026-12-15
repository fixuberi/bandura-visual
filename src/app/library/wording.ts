import type { CompositionInfo, ScanInfo, ScanType, VersionReason } from '../../core/library';
import type { ScoreSource } from '../../core/score';
import type { ConfirmRequest } from '../ui/confirm/confirm';

/** Ukrainian wording of the «Бібліотека» page: labels, meta lines under titles, confirm questions. */

/** Which column a composition row is shown in: under its scan, «Файли» or «Записи». */
export type RowKind = 'scan' | 'file' | 'recording';

export const SOURCE_LABEL: Record<ScoreSource, string> = { musicxml: 'MusicXML', midi: 'MIDI', omr: 'скан', recording: 'запис', audio: 'аудіо' };

export const REASON_LABEL: Record<VersionReason, string> = {
  create: 'перша версія',
  auto: 'автозбереження',
  manual: 'збережено вручну',
  'before-edit': 'перед правками',
  'before-restore': 'перед відновленням',
};

/** The tag on a scan card. */
export const SCAN_TYPE_LABEL: Record<ScanType, string> = { composition: 'композиція', exercise: 'вправа' };

/** The «⋯» item that switches a scan's type (B2). */
export const SWITCH_TYPE_LABEL: Record<ScanType, string> = { composition: 'Зробити вправою', exercise: 'Зробити композицією' };

/** Every destructive action asks first (W10). */
export const CONFIRM = {
  scanToTrash: {
    title: 'Перенести скан у кошик?',
    detail: 'Разом з усіма композиціями з нього. Можна відновити з «Кошика».',
    ok: 'У кошик',
    danger: true,
  },
  compositionToTrash: { title: 'Перенести композицію в кошик?', detail: 'Разом з версіями. Можна відновити з «Кошика».', ok: 'У кошик', danger: true },
  purge: { title: 'Видалити назавжди?', detail: 'Разом з усіма версіями. Відновити вже не вийде.', ok: 'Видалити назавжди', danger: true },
} as const satisfies Record<string, ConfirmRequest>;

/** «1 сторінка», «3 сторінки», «7 сторінок». */
export function pagesLabel(n: number): string {
  return `${n} ${plural(n, 'сторінка', 'сторінки', 'сторінок')}`;
}

/** «1 версія», «2 версії», «5 версій». */
export function versionsLabel(n: number): string {
  return `${n} ${plural(n, 'версія', 'версії', 'версій')}`;
}

/** ms → «12.11.2026 14:05» (local time). */
export function formatDate(ms: number): string {
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Seconds → «0:48», «12:05» (whole seconds). */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Tag next to a row's title: MusicXML / MIDI for files, the audio file's extension for recordings, none under a scan. */
export function rowTag(c: CompositionInfo, kind: RowKind): string {
  if (kind === 'scan') return '';
  if (kind === 'file') return SOURCE_LABEL[c.source];
  const ext = /\.([^.\\/]+)$/.exec(c.recording?.fileName ?? '')?.[1];
  return ext ? ext.toUpperCase() : '';
}

/**
 * Meta line of a row: under a scan «розпізнано <created>[ · змінено <updated>]»; a file «відкрито <created> · N версій»;
 * a recording «m:ss · розпізнано <created>».
 */
export function rowMeta(c: CompositionInfo, kind: RowKind): string {
  if (kind === 'file') return `відкрито ${formatDate(c.createdAt)} · ${versionsLabel(c.versionCount)}`;
  const recognized = `розпізнано ${formatDate(c.createdAt)}`;
  if (kind === 'recording') return c.recording ? `${formatDuration(c.recording.duration)} · ${recognized}` : recognized;
  const changed = formatDate(c.updatedAt);
  return changed === formatDate(c.createdAt) ? recognized : `${recognized} · змінено ${changed}`;
}

/** «7 сторінок · завантажено 12.11.2026 14:05» (no pages → only the date). */
export function scanMeta(s: ScanInfo): string {
  const loaded = `завантажено ${formatDate(s.createdAt)}`;
  return s.pageCount ? `${pagesLabel(s.pageCount)} · ${loaded}` : loaded;
}

/** Trash row: «скан · видалено …», «запис · видалено …», «MusicXML · видалено …», «композиція зі скану · видалено …». */
export function trashMeta(what: ScanInfo | CompositionInfo): string {
  const kind = 'source' in what ? TRASH_KIND[what.source] : 'скан';
  return `${kind} · видалено ${formatDate(what.deletedAt ?? what.updatedAt)}`;
}

const TRASH_KIND: Record<ScoreSource, string> = { musicxml: 'MusicXML', midi: 'MIDI', omr: 'композиція зі скану', recording: 'запис', audio: 'запис' };

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  return mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? few : many;
}
