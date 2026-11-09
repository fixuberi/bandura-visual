import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** src/core is framework-free TypeScript: no Angular, RxJS, zone.js or app code (architecture §2). */
describe('core boundary', () => {
  const FORBIDDEN = /(?:from\s+|import\s*\(\s*|require\s*\(\s*)['"](@angular\/[^'"]*|rxjs[^'"]*|zone\.js|[^'"]*\/app\/[^'"]*)['"]/g;

  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
    });

  it('has no framework imports', () => {
    const all = files('src/core');
    expect(all.length).toBeGreaterThan(5);
    const offenders = all.flatMap((f) =>
      [...readFileSync(f, 'utf8').matchAll(FORBIDDEN)].map((m) => `${f}: ${m[1]}`),
    );
    expect(offenders).toEqual([]);
  });
});
