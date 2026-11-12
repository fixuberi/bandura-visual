/**
 * core/recognition - скани, розпізнані Audiveris (MusicXML) -> Score для бандури. Чистий TS, без Electron:
 * сам запуск Audiveris живе в electron/recognition/, сюди приходить лише текст MusicXML кожної сторінки.
 *
 *   scoreFromScan(pages)
 *     scan-staves.ts     mergeScanStaves: з кожної сторінки два НИЖНІ стани -> партія бандури (2 стани, без <lyric>),
 *                        стан прямо над ними (якщо станів ≥ 3) -> партія голосу (F16, з текстом), вище - відкидає.
 *                        Сторінки підряд, такти обох партій один до одного, розриви систем/сторінок зберігає
 *                        (системи - точки синхронізації: сума тривалостей станів у системі часто не сходиться)
 *     importMusicXml     далі все як для будь-якого MusicXML: руки з <words>, ліги, форшлаги, тріолі, системи
 *     ролі партій        за позицією (id), не за текстом: голос без жодного слова - все одно голос;
 *                        партія голосу без нот (усі сторінки по 2 стани) зі Score прибирається
 *     -> Score { source: 'omr', title з імені першого файлу, темп 60 якщо в XML немає } + report
 *
 * Нот без струни (missing) тут не рахуємо: це робить buildTimeline у викликача.
 */
import { importMusicXml, type Score } from '../score';
import { BANDURA_PART_ID, mergeScanStaves, type PageXml, VOICE_PART_ID } from './scan-staves';

export type { PageXml } from './scan-staves';

/** Темп, коли розпізнаний файл його не містить (скани зазвичай без метронома). */
export const OMR_DEFAULT_TEMPO = 60;

export interface ScanReport {
  readonly pages: number;
  readonly systems: number;
  /** Систем на кожній сторінці (за порядком). */
  readonly systemsPerPage: readonly number[];
  /** Усі ноти: бандура + голос. */
  readonly notes: number;
  /** Ноти партії голосу (F16). */
  readonly voiceNotes: number;
  /** Стани над голосом, що відкинуто. */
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
  const merged = mergeScanStaves(pageXmls, title);
  const imported = importMusicXml(merged.xml);
  const voiceNotes = imported.notes.filter((n) => n.partId === VOICE_PART_ID).length;
  const score: Score = {
    ...imported,
    parts: imported.parts
      .filter((p) => p.id === BANDURA_PART_ID || (p.id === VOICE_PART_ID && voiceNotes > 0))
      .map((p) => ({ ...p, role: p.id === VOICE_PART_ID ? 'voice' : 'bandura' })),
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
      voiceNotes,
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
