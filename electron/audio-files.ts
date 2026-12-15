/**
 * «Відкрити запис…» / «Відкрити запис струн…» (F15, main only): a dialog for one audio file, starting in the recordings
 * folder; the renderer gets its bytes and path (the path is kept with the transcribed composition for MR.4).
 * Smoke: `BANDURA_SMOKE_AUDIO="<calibration.wav>;<recording.wav>"` — each call takes the next file instead of a dialog.
 */
import { dialog, shell, type BrowserWindow } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AudioFile } from '../src/app/desktop/desktop-api';
import { recordingsDir } from './recordings';

const AUDIO_EXT = ['wav', 'flac', 'mp3', 'ogg', 'm4a'];
const MAX_BYTES = 1024 * 1024 * 1024;

const smokeQueue: string[] | null =
  process.env['BANDURA_SMOKE'] === '1' && process.env['BANDURA_SMOKE_AUDIO'] ? process.env['BANDURA_SMOKE_AUDIO'].split(';').filter(Boolean) : null;

export function smokeAudioPaths(): readonly string[] | null {
  return smokeQueue;
}

export async function openAudioFile(win: BrowserWindow | null, purpose: unknown): Promise<AudioFile | null> {
  const file = smokeQueue ? (smokeQueue.shift() ?? null) : await pick(win, purpose === 'calibration' ? 'Відкрити запис струн 1 → 21' : 'Відкрити запис');
  if (!file) return null;
  const stat = await fs.promises.stat(file);
  if (stat.size > MAX_BYTES) throw new Error('файл завеликий');
  const bytes = await fs.promises.readFile(file);
  return { fileName: path.basename(file), path: file, bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
}

/**
 * «Показати файл» (BV-10): reveals one audio file in the system file manager. Only an absolute path to an existing file
 * with an audio extension is accepted; anything else → false (no throw).
 */
export function showRecordingFile(file: unknown): boolean {
  if (typeof file !== 'string' || file.length === 0 || file.length > 1000 || file.includes('\0') || !path.isAbsolute(file)) return false;
  if (!AUDIO_EXT.includes(path.extname(file).slice(1).toLowerCase())) return false;
  try {
    if (!fs.statSync(file).isFile()) return false;
  } catch {
    return false;
  }
  shell.showItemInFolder(file);
  return true;
}

async function pick(win: BrowserWindow | null, title: string): Promise<string | null> {
  const dir = recordingsDir();
  const opts: Electron.OpenDialogOptions = {
    title,
    properties: ['openFile'],
    ...(fs.existsSync(dir) ? { defaultPath: dir } : {}),
    filters: [{ name: 'Аудіо', extensions: AUDIO_EXT }],
  };
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
}
