/**
 * Test-only file access (Node). Specs run with the repo root as cwd.
 *
 * musicxml/  — small synthetic fixtures, one feature each.
 * omr/audiveris/ — Audiveris 5.11 output for «Про Супруна» (pN.musicxml) and its .omr sheets trimmed to systems,
 *               staves and noteheads (pN.sheet.xml, what core/recognition/note-boxes reads), pages 1–3.
 * reference/ — real pieces (e.g. «Про Супруна» from M−1). Drop a *.musicxml there: reference.spec.ts picks it up.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'src/core/fixtures';

export function fixture(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8');
}

export function fixtureFiles(dir: string, ext = '.musicxml'): string[] {
  const full = join(ROOT, dir);
  return existsSync(full) ? readdirSync(full).filter((f) => f.endsWith(ext)).map((f) => `${dir}/${f}`) : [];
}
