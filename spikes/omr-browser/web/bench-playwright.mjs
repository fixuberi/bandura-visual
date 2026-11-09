// Usage: node bench-playwright.mjs "<page?query>" <out-name>
import { chromium } from 'playwright';
import fs from 'node:fs';
const [pageQ, name] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
const p = await b.newPage();
p.on('console', (m) => console.log('[page]', m.text().slice(0, 300)));
await p.goto(`http://localhost:8765/${pageQ}`);
await p.waitForFunction(() => window.spikeResult || window.spikeError, null, { timeout: 20 * 60 * 1000, polling: 1000 });
const r = await p.evaluate(() => window.spikeResult || { error: window.spikeError });
fs.mkdirSync('../out/browser', { recursive: true });
fs.writeFileSync(`../out/browser/${name}.json`, JSON.stringify(r, null, 1));
console.log(JSON.stringify(r));
await b.close();
