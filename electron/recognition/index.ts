/**
 * Розпізнавання скану (лише main): сторінки-зображення -> MusicXML від Audiveris. Рендерер шляхів не бачить і нічого не
 * запускає; він отримує текст MusicXML кожної сторінки й сам збирає Score (src/core/recognition/scoreFromScan).
 *
 *   ipc recognize:scan -> pickScanFiles() (діалог, натуральний порядок імен; null = скасовано)
 *     для кожної сторінки ПО ЧЕРЗІ (один процес Audiveris на сторінку, ≈ 10-16 с з холодним JVM):
 *       prepare-image.ts   копія в робочу теку + зменшення, якщо > 9 Мпікс
 *       audiveris.ts       Audiveris -batch -transcribe -export  ->  MusicXML (або mvt1, mvt2...)
 *       omr-project.ts     + sheet#1.xml із проєкту <name>.omr (zip): межі голівок для рамок нот (M3b)
 *       progress -> рендерер (recognize:progress: сторінка i з n, фаза)
 *     -> { ok, pages: [{ fileName, musicXml[], omrSheet, image }] } або типізована помилка; робоча тека в os.tmpdir() видаляється
 *        image = PNG, який бачив Audiveris (+ розмір і масштаб до оригіналу) - рендерер кладе його в бібліотеку
 *   ipc recognize:cancel -> вбиває поточний процес; результат поточного виклику = { kind: 'cancelled' }
 *
 * Типи обміну - src/app/desktop/desktop-api.ts (спільні з рендерером і preload).
 */
import { dialog, type BrowserWindow } from 'electron';
import type { ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RecognizedPage, RecognizeProgress, RecognizeResult } from '../../src/app/desktop/desktop-api';
import { AudiverisFailure, findEngine, killTree, runAudiveris, type AudiverisRun } from './audiveris';
import { preparePage } from './prepare-image';

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'tif', 'tiff', 'bmp'];
const collator = new Intl.Collator('uk', { numeric: true, sensitivity: 'base' });

interface Job {
  cancelled: boolean;
  child?: ChildProcess;
}
let current: Job | null = null;

/** Для smoke: зі змінної середовища замість діалогу (список через «;»). */
export function smokeScanPaths(): string[] | null {
  const v = process.env['BANDURA_SMOKE'] === '1' ? process.env['BANDURA_SMOKE_SCAN'] : undefined;
  return v ? v.split(';').filter(Boolean) : null;
}

export async function pickScanFiles(win: BrowserWindow | null): Promise<string[] | null> {
  const preset = smokeScanPaths();
  if (preset) return sortNatural(preset);
  const opts: Electron.OpenDialogOptions = {
    title: 'Відкрити скан',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Зображення', extensions: IMAGE_EXT }],
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths.length ? null : sortNatural(r.filePaths);
}

/** Smoke: `BANDURA_SMOKE_DUMP=<тека>` - зберегти вихід рушія (pN.png, pN.mvtK.xml, pN.sheet.xml) для перевірки рамок. */
async function smokeDump(page: number, run: AudiverisRun, png: Buffer | null): Promise<void> {
  const dir = process.env['BANDURA_SMOKE'] === '1' ? process.env['BANDURA_SMOKE_DUMP'] : undefined;
  if (!dir) return;
  await fs.promises.mkdir(dir, { recursive: true });
  if (png) await fs.promises.writeFile(path.join(dir, `p${page}.png`), png);
  for (const [k, xml] of run.musicXml.entries()) await fs.promises.writeFile(path.join(dir, `p${page}.mvt${k + 1}.xml`), xml);
  if (run.omrSheet) await fs.promises.writeFile(path.join(dir, `p${page}.sheet.xml`), run.omrSheet);
}

export function sortNatural(files: string[]): string[] {
  return [...files].sort((a, b) => collator.compare(path.basename(a), path.basename(b)));
}

export function cancelRecognize(): void {
  if (!current) return;
  current.cancelled = true;
  if (current.child) killTree(current.child);
}

export async function recognizeFiles(files: string[], progress: (p: RecognizeProgress) => void): Promise<RecognizeResult> {
  if (current) return { ok: false, error: { kind: 'busy' } };
  const engine = findEngine();
  if (!engine) return { ok: false, error: { kind: 'engine-missing' } };

  const job: Job = { cancelled: false };
  current = job;
  const work = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'bandura-omr-'));
  const smoke = process.env['BANDURA_SMOKE'] === '1';
  try {
    const pages: RecognizedPage[] = [];
    for (let i = 0; i < files.length; i++) {
      const fileName = path.basename(files[i]);
      const page = i + 1;
      const dir = path.join(work, `p${page}`);
      const emit = (phase: RecognizeProgress['phase']) => progress({ page, total: files.length, fileName, phase });
      try {
        if (job.cancelled) return { ok: false, error: { kind: 'cancelled' } };
        emit('prepare');
        const t0 = Date.now();
        const prepared = await preparePage(files[i], dir);
        if (job.cancelled) return { ok: false, error: { kind: 'cancelled' } };
        emit('recognize');
        const t1 = Date.now();
        const run = await runAudiveris(engine, prepared.file, path.join(dir, 'out'), (c) => (job.child = c));
        if (job.cancelled) return { ok: false, error: { kind: 'cancelled' } };
        if (smoke) {
          const sec = (a: number, b: number) => ((b - a) / 1000).toFixed(1);
          const size = prepared.scaled ? ` (-> ${prepared.width}x${prepared.height})` : '';
          const png = prepared.png ? `, png ${(prepared.png.length / 1e6).toFixed(1)} MB` : ', no png';
          const omr = run.omrSheet ? `, omr sheet ${(run.omrSheet.length / 1e6).toFixed(1)} MB` : ', no omr';
          console.log(
            `[recognize] ${page}/${files.length} ${fileName}: prepare ${sec(t0, t1)}s${size}, audiveris ${sec(t1, Date.now())}s, ${run.musicXml.length} xml${omr}${png}`,
          );
          await smokeDump(page, run, prepared.png);
        }
        const image =
          prepared.png && prepared.width && prepared.height
            ? { png: new Uint8Array(prepared.png), width: prepared.width, height: prepared.height, scale: prepared.scale }
            : null;
        pages.push({ fileName, musicXml: run.musicXml, omrSheet: run.omrSheet, image });
      } catch (e) {
        if (job.cancelled) return { ok: false, error: { kind: 'cancelled' } };
        const log = e instanceof AudiverisFailure ? e.logTail : '';
        const message = e instanceof Error ? e.message : String(e);
        return { ok: false, error: { kind: 'page-failed', page, fileName, message, log } };
      }
    }
    return { ok: true, pages };
  } finally {
    current = null;
    void fs.promises.rm(work, { recursive: true, force: true }).catch(() => undefined);
  }
}
