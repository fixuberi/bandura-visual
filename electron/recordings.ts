/**
 * Where and how recordings reach the disk (main process only). The renderer sends a name and WAV bytes; this
 * module decides the folder (<Documents>/Bandura Visual/Записи), makes the name safe and never overwrites.
 */
import { app, shell } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

const MAX_BYTES = 1024 * 1024 * 1024; // 1 GiB: ~3.5 h at 48 kHz / 24-bit
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function recordingsDir(): string {
  return path.join(app.getPath('documents'), 'Bandura Visual', 'Записи');
}

/** A file-name stem that is valid on Windows: no path parts, no reserved characters, never empty. */
export function sanitizeStem(name: string): string {
  let stem = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\.wav$/i, '')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 120)
    .replace(/[. ]+$/, '');
  if (!stem || RESERVED.test(stem)) stem = `запис${stem ? ' ' + stem : ''}`;
  return stem;
}

export async function saveRecording(fileName: unknown, wav: unknown): Promise<{ path: string }> {
  if (typeof fileName !== 'string' || fileName.length === 0 || fileName.length > 400) throw new Error('bad file name');
  const bytes =
    wav instanceof ArrayBuffer ? new Uint8Array(wav) : ArrayBuffer.isView(wav) ? new Uint8Array(wav.buffer, wav.byteOffset, wav.byteLength) : null;
  if (!bytes || bytes.length < 44 || bytes.length > MAX_BYTES) throw new Error('bad wav data');
  if (Buffer.from(bytes.subarray(0, 4)).toString('latin1') !== 'RIFF') throw new Error('not a WAV');

  const dir = recordingsDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const stem = sanitizeStem(fileName);
  for (let n = 1; n < 1000; n++) {
    const file = path.join(dir, `${stem}${n === 1 ? '' : ` (${n})`}.wav`);
    try {
      await fs.promises.writeFile(file, bytes, { flag: 'wx' }); // fails if it exists: never overwrite
      return { path: file };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
    }
  }
  throw new Error('too many files with this name');
}

export async function showRecordingsFolder(): Promise<void> {
  const dir = recordingsDir();
  await fs.promises.mkdir(dir, { recursive: true });
  const error = await shell.openPath(dir);
  if (error) throw new Error(error);
}
