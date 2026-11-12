/**
 * Підготовка сторінки для Audiveris (лише main): копія з ASCII-іменем у робочій теці + зменшення, якщо більше за ліміт.
 * Audiveris відхиляє зображення > 20 Мпікс ("Too large image"), а скани - 1-бітні PNG ≈ 82 Мпікс (1200 dpi).
 * Зменшення до ≈ 8.5 Мпікс дає інтерліньй ≈ 21 px, на якому Audiveris працює добре.
 * `png` - саме те зображення, яке побачив Audiveris (байти того ж файлу; jpeg без зменшення - перекодований у PNG):
 * його зберігає бібліотека, і координати нот (M3b) відносяться до нього. tif/bmp nativeImage не читає -> png немає.
 */
import { nativeImage } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

const MAX_MPIX = 9;
const TARGET_MPIX = 8.5;

export interface PreparedPage {
  readonly file: string;
  readonly width?: number;
  readonly height?: number;
  readonly scaled: boolean;
  /** Підготовлений розмір / оригінальний (1 = не зменшено). */
  readonly scale: number;
  readonly png: Buffer | null;
}

export async function preparePage(src: string, workDir: string): Promise<PreparedPage> {
  await fs.promises.mkdir(workDir, { recursive: true });
  const ext = path.extname(src).toLowerCase();
  const dst = path.join(workDir, `page${ext}`);

  // nativeImage знає лише png/jpeg; tif/bmp віддаємо як є (Audiveris прочитає сам або скаже про розмір).
  if (ext === '.png' || ext === '.jpg' || ext === '.jpeg') {
    const img = nativeImage.createFromPath(src);
    if (img.isEmpty()) throw new Error('не вдалося прочитати зображення');
    const { width, height } = img.getSize();
    const mpix = (width * height) / 1e6;
    if (mpix > MAX_MPIX) {
      const k = Math.sqrt(TARGET_MPIX / mpix);
      const w = Math.round(width * k);
      const h = Math.round(height * k);
      const small = img.resize({ width: w, height: h, quality: 'best' });
      const out = path.join(workDir, 'page.png');
      const png = small.toPNG();
      await fs.promises.writeFile(out, png);
      return { file: out, width: w, height: h, scaled: true, scale: w / width, png };
    }
    await fs.promises.copyFile(src, dst);
    const png = ext === '.png' ? await fs.promises.readFile(dst) : img.toPNG();
    return { file: dst, width, height, scaled: false, scale: 1, png };
  }
  await fs.promises.copyFile(src, dst);
  return { file: dst, scaled: false, scale: 1, png: null };
}
