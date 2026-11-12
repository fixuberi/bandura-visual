/**
 * Запуск Audiveris (лише main): де лежить рушій, його ізольований APPDATA, один процес на сторінку.
 *
 * Рушій шукається так: env BANDURA_AUDIVERIS_HOME -> <resources>/engines/audiveris (запакований, M5) ->
 * <репо>/engines/audiveris/runtime (розробка). Конфіг, логи й мови OCR Audiveris пише в %APPDATA%\AudiverisLtd\audiveris,
 * тому процесу підсовуємо власні APPDATA/LOCALAPPDATA у <userData>/engines/audiveris і кладемо туди tessdata (eng+ukr).
 */
import { app } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readOmrSheetXml } from './omr-project';

const EXE = process.platform === 'win32' ? 'Audiveris.exe' : 'bin/Audiveris';
const LOG_TAIL_BYTES = 6000;

export function findEngine(): string | null {
  const candidates = [
    process.env['BANDURA_AUDIVERIS_HOME'],
    process.resourcesPath ? path.join(process.resourcesPath, 'engines', 'audiveris') : undefined,
    path.join(__dirname, '..', '..', '..', 'engines', 'audiveris', 'runtime'), // dist-electron/electron/recognition -> корінь репо
  ];
  for (const c of candidates) {
    if (c && fs.existsSync(path.join(c, EXE))) return c;
  }
  return null;
}

/** APPDATA/LOCALAPPDATA для дочірнього процесу + tessdata на місці (копія з теки рушія при першому запуску). */
async function prepareEnv(engineHome: string): Promise<NodeJS.ProcessEnv> {
  const base = path.join(app.getPath('userData'), 'engines', 'audiveris');
  const appdata = path.join(base, 'appdata');
  const localappdata = path.join(base, 'localappdata');
  const tessdata = path.join(appdata, 'AudiverisLtd', 'audiveris', 'config', 'tessdata');
  await fs.promises.mkdir(tessdata, { recursive: true });
  await fs.promises.mkdir(localappdata, { recursive: true });
  const from = path.join(engineHome, 'tessdata');
  if (fs.existsSync(from)) {
    for (const f of await fs.promises.readdir(from)) {
      const to = path.join(tessdata, f);
      if (f.endsWith('.traineddata') && !fs.existsSync(to)) await fs.promises.copyFile(path.join(from, f), to);
    }
  }
  return { ...process.env, APPDATA: appdata, LOCALAPPDATA: localappdata };
}

export interface AudiverisRun {
  /** MusicXML кожної частини (mvt1, mvt2... за порядком). */
  readonly musicXml: string[];
  /** Аркуш проєкту Audiveris (.omr -> sheet#1.xml): межі голівок для рамок нот (M3b); null - проєкту немає. */
  readonly omrSheet: string | null;
}

export class AudiverisFailure extends Error {
  constructor(
    message: string,
    readonly logTail: string,
  ) {
    super(message);
  }
}

/** Обробляє одне зображення. `onChild` віддає процес, щоб його можна було вбити. */
export async function runAudiveris(
  engineHome: string,
  image: string,
  outDir: string,
  onChild: (child: ChildProcess) => void,
): Promise<AudiverisRun> {
  const env = await prepareEnv(engineHome);
  await fs.promises.mkdir(outDir, { recursive: true });
  const args = [
    '-batch',
    '-transcribe',
    '-export',
    '-output',
    outDir,
    '-constant',
    'org.audiveris.omr.sheet.BookManager.useCompression=false',
    '-constant',
    'org.audiveris.omr.text.Language.defaultSpecification=ukr+eng',
    '--',
    image,
  ];
  let log = '';
  const code = await new Promise<number | null>((resolve, reject) => {
    const child = spawn(path.join(engineHome, EXE), args, { env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    onChild(child);
    const grab = (d: Buffer) => {
      log = (log + d.toString('utf8')).slice(-LOG_TAIL_BYTES * 2);
    };
    child.stdout.on('data', grab);
    child.stderr.on('data', grab);
    child.on('error', reject);
    child.on('close', resolve);
  });

  const tail = log.slice(-LOG_TAIL_BYTES).trim();
  const files = await findXml(outDir);
  if (code !== 0 && !files.length) throw new AudiverisFailure(`Audiveris завершився з кодом ${code}`, tail);
  if (!files.length) throw new AudiverisFailure('Audiveris не створив MusicXML (нічого не розпізнано)', tail);
  return {
    musicXml: await Promise.all(files.map((f) => fs.promises.readFile(f, 'utf8'))),
    omrSheet: await readOmrSheetXml(outDir),
  };
}

/** <out>/<name>/<name>.xml або <name>.mvt1.xml, .mvt2.xml... - за порядком частин. */
async function findXml(dir: string): Promise<string[]> {
  const found: string[] = [];
  const walk = async (d: string) => {
    for (const e of await fs.promises.readdir(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.name.endsWith('.xml')) found.push(p);
    }
  };
  await walk(dir);
  const mvt = (f: string) => Number(/\.mvt(\d+)\.xml$/.exec(f)?.[1] ?? 0);
  const split = found.filter((f) => mvt(f) > 0).sort((a, b) => mvt(a) - mvt(b));
  return split.length ? split : found.slice(0, 1);
}

/** Вбиває процес разом із дітьми (на Windows лаунчер може породжувати java). */
export function killTree(child: ChildProcess): void {
  if (child.pid === undefined || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else {
    child.kill('SIGKILL');
  }
}
