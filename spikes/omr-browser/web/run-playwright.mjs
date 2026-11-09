// Runs the spike page in installed Chrome via Playwright and saves the result.
// Usage: node run-playwright.mjs <ep: wasm|webgpu> [img] [threads] [--headed]
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [ep = 'wasm', img = 'tabi.jpg', threads = '0'] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const headed = process.argv.includes('--headed');
const outDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'out', 'browser');
fs.mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !headed,
  args: ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--js-flags=--max-old-space-size=8192'],
});
const page = await browser.newPage();
page.on('console', (m) => console.log('[page]', m.text().slice(0, 400)));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const gpu = await page.goto('http://localhost:8765/probe-404').then(() =>
  page.evaluate(async () => {
    if (!navigator.gpu) return 'navigator.gpu missing';
    const a = await navigator.gpu.requestAdapter();
    return a ? JSON.stringify(a.info || {}) : 'no adapter';
  }));
console.log('WebGPU adapter:', gpu);
await page.close();

const p2 = await browser.newPage();
p2.on('console', (m) => console.log('[page]', m.text().slice(0, 400)));
p2.on('pageerror', (e) => console.log('[pageerror]', e.message));
await p2.goto(`http://localhost:8765/index.html?ep=${ep}&img=${img}&threads=${threads}${process.argv.includes("--orig") ? "&orig=1" : ""}`);
await p2.waitForFunction(() => window.spikeResult || window.spikeError, null, { timeout: 30 * 60 * 1000, polling: 2000 });
const result = await p2.evaluate(() => window.spikeResult || { error: window.spikeError });
const tag = `${path.parse(img).name}-${ep}-t${threads}`;
if (result.musicxml) fs.writeFileSync(path.join(outDir, `${tag}.musicxml`), result.musicxml);
delete result.musicxml;
fs.writeFileSync(path.join(outDir, `${tag}.json`), JSON.stringify(result, null, 1));
console.log('saved', path.join(outDir, `${tag}.json`));
await browser.close();
