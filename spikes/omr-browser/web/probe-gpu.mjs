// Prints the WebGPU adapter Chrome picks (default and high-performance).
import { chromium } from 'playwright';
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-webgpu'] });
const p = await b.newPage();
await p.goto('http://localhost:8765/probe-404');
console.log(await p.evaluate(async () => {
  const out = {};
  for (const pp of [undefined, 'high-performance', 'low-power']) {
    const a = await navigator.gpu?.requestAdapter(pp ? { powerPreference: pp } : {});
    out[pp || 'default'] = a ? { vendor: a.info.vendor, arch: a.info.architecture, desc: a.info.description, f16: a.features.has('shader-f16') } : null;
  }
  return JSON.stringify(out, null, 1);
}));
await b.close();
