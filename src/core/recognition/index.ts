/**
 * core/recognition - скани, розпізнані Audiveris (MusicXML) -> Score для бандури. Чистий TS, без Electron:
 * сам запуск Audiveris живе в electron/recognition/, сюди приходить лише текст MusicXML кожної сторінки.
 *
 *   scoreFromScan(pages)
 *     bandura-staves.ts  mergeBanduraStaves: з кожної сторінки лишає ДВА НИЖНІ стани (D13: голос не маскуємо,
 *                        він завжди зверху), зводить у одну партію на 2 стани, сторінки підряд, розриви систем/сторінок
 *                        зберігає (системи - точки синхронізації: сума тривалостей станів у системі часто не сходиться)
 *     importMusicXml     далі все як для будь-якого MusicXML: руки з <words>, ліги, форшлаги, тріолі, системи
 *     -> Score { source: 'omr', title з імені першого файлу, темп 60 якщо в XML немає } + report
 *
 * Нот без струни (missing) тут не рахуємо: це робить buildTimeline у викликача.
 */
import { importMusicXml, type Score } from '../score';
import { mergeBanduraStaves, type PageXml } from './bandura-staves';

export type { PageXml } from './bandura-staves';

/** Темп, коли розпізнаний файл його не містить (скани зазвичай без метронома). */
export const OMR_DEFAULT_TEMPO = 60;

export interface ScanReport {
  readonly pages: number;
  readonly systems: number;
  /** Систем на кожній сторінці (за порядком). */
  readonly systemsPerPage: readonly number[];
  readonly notes: number;
  /** Верхні стани (голос тощо), що відкинуто. */
  readonly droppedStaves: number;
}

export interface ScanOptions {
  /** Назва твору; інакше - з імені першого файлу. */
  readonly title?: string;
  readonly firstFileName?: string;
}

/** Одна сторінка = один MusicXML або кілька (mvt1, mvt2...) за порядком. */
export type ScanPageXml = string | readonly string[];

export function scoreFromScan(pages: readonly ScanPageXml[], opts: ScanOptions = {}): { score: Score; report: ScanReport } {
  if (!pages.length) throw new Error('Немає жодної розпізнаної сторінки');
  const title = opts.title ?? titleFromFileName(opts.firstFileName ?? '');
  const pageXmls: PageXml[] = pages.map((p) => ({ parts: typeof p === 'string' ? [p] : p }));
  const merged = mergeBanduraStaves(pageXmls, title);
  const imported = importMusicXml(merged.xml);
  const score: Score = {
    ...imported,
    source: 'omr',
    tempoBpm: merged.hasTempo ? imported.tempoBpm : OMR_DEFAULT_TEMPO,
  };
  const systemsPerPage = pages.map((_, i) => score.systems.filter((s) => s.page === i + 1).length);
  return {
    score,
    report: {
      pages: pages.length,
      systems: score.systems.length,
      systemsPerPage,
      notes: score.notes.length,
      droppedStaves: merged.droppedStaves,
    },
  };
}

/** «супрун 3.png» -> «супрун»: без розширення, без номера сторінки наприкінці. */
export function titleFromFileName(fileName: string): string {
  const base = fileName.replace(/^.*[\/]/, '').replace(/\.[^.]+$/, '');
  const stem = base.replace(/[\s_-]*(?:стор\.?|page|p)?[\s_-]*\d+\s*$/i, '').trim();
  return stem || base.trim();
}
