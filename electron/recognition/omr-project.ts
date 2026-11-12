/**
 * Проєкт Audiveris (`<name>.omr`, zip) -> текст `sheet#1/sheet#1.xml`: там точні межі кожної голівки (M3b, рамки нот).
 * Розбір - у рендерері (src/core/recognition/note-boxes); тут лише дістаємо файл. Без залежностей: центральний
 * каталог zip + zlib.inflateRawSync (Audiveris пише deflate або stored).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const SHEET = /^sheet#\d+\/sheet#\d+\.xml$/;

/** Перший `*.omr` у теці виводу (рекурсивно) -> XML першого аркуша; null, якщо проєкту немає чи він не читається. */
export async function readOmrSheetXml(outDir: string): Promise<string | null> {
  const file = await findOmr(outDir);
  if (!file) return null;
  try {
    return sheetXml(await fs.promises.readFile(file));
  } catch {
    return null;
  }
}

async function findOmr(dir: string): Promise<string | null> {
  for (const e of await fs.promises.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const found = await findOmr(p);
      if (found) return found;
    } else if (e.name.endsWith('.omr')) return p;
  }
  return null;
}

export function sheetXml(zip: Buffer): string | null {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 0xffff); i--) {
    if (zip.readUInt32LE(i) === EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  for (let k = 0; k < count && zip.readUInt32LE(at) === CENTRAL; k++) {
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extraLen + commentLen;
    if (!SHEET.test(name) || zip.readUInt32LE(local) !== LOCAL) continue;
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    if (method === 0) return data.toString('utf8');
    if (method === 8) return inflateRawSync(data).toString('utf8');
    return null;
  }
  return null;
}
