// Orchestrates the spike: Pyodide (oemer post-processing) + onnxruntime-web (2 UNets).
// Result lands in window.spikeResult for the Playwright runner.
import * as ort from './node_modules/onnxruntime-web/dist/ort.all.min.mjs';
import { loadPyodide } from './vendor/pyodide/pyodide.mjs';

const q = new URLSearchParams(location.search);
const ep = q.get('ep') || 'wasm';
const img = q.get('img') || 'tabi.jpg';
const threads = Number(q.get('threads') || 0);
const logEl = document.getElementById('log');
const t = {};
const now = () => performance.now() / 1000;
const log = (m) => { console.log(m); logEl.textContent += m + '\n'; };

async function main() {
  const T0 = now();
  log(`ep=${ep} img=${img} crossOriginIsolated=${crossOriginIsolated} cores=${navigator.hardwareConcurrency}`);
  ort.env.wasm.wasmPaths = new URL('./node_modules/onnxruntime-web/dist/', location.href).href;
  if (threads) ort.env.wasm.numThreads = threads;

  // 1) Pyodide + packages
  let s = now();
  const py = await loadPyodide({ indexURL: new URL('./vendor/pyodide/', location.href).href });
  t.pyodide_boot = now() - s;
  s = now();
  await py.loadPackage(['numpy', 'opencv-python', 'scipy', 'scikit-learn', 'pillow', 'typing-extensions']);
  t.packages_load = now() - s;
  s = now();
  const zip = await (await fetch('./models/oemer-pkg.zip')).arrayBuffer();
  py.unpackArchive(zip, 'zip', { extractDir: '/lib/python3.14/site-packages' });
  py.FS.mkdirTree('/work');
  py.FS.writeFile('/work/' + img, new Uint8Array(await (await fetch('/samples/' + img)).arrayBuffer()));
  py.FS.writeFile('/work/oemer_driver.py', await (await fetch('./oemer_driver.py')).text());
  await py.runPythonAsync(`import sys; sys.path.insert(0, '/work'); import oemer_driver`);
  t.oemer_import = now() - s;

  // 2) ONNX sessions
  const sessions = {};
  for (const key of ['unet_big', 'seg_net']) {
    s = now();
    const file = key === 'unet_big' && q.get('orig') ? 'unet_big.orig' : key;
    const buf = await (await fetch(`./models/${file}.onnx`)).arrayBuffer();
    sessions[key] = await ort.InferenceSession.create(buf, {
      executionProviders: ep === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'],
      graphOptimizationLevel: 'all',
    });
    t[`session_${key}`] = now() - s;
  }
  const win = { unet_big: 256, seg_net: 288 };
  const nnTime = { unet_big: 0, seg_net: 0 };
  globalThis.runModel = async (key, data, n) => {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
    const sess = sessions[key];
    const a = performance.now();
    const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('uint8', u8, [n, win[key], win[key], 3]) });
    const res = out[sess.outputNames[0]];
    const d = res.location === 'cpu' ? res.data : await res.getData();
    nnTime[key] += (performance.now() - a) / 1000;
    return d;
  };

  // 3) Run oemer
  s = now();
  const r = await py.runPythonAsync(`
import json, oemer_driver
json.dumps(await oemer_driver.run('/work/${img}', '/work/out'))`);
  t.omr_run = now() - s;
  const res = JSON.parse(r);
  t.total_wall = now() - T0;

  const resources = performance.getEntriesByType('resource').map((e) => ({
    name: e.name.replace(location.origin, ''), bytes: e.decodedBodySize, ms: Math.round(e.duration),
  }));
  window.spikeResult = {
    ep, img, threads: ort.env.wasm.numThreads, crossOriginIsolated, timings: t,
    nn_js_side: nnTime, py_stats: res.stats, musicxml: res.musicxml, resources,
  };
  log(JSON.stringify({ timings: t, nnTime, py: res.stats }, null, 1));
}

main().catch((e) => { log('ERROR ' + (e.stack || e)); window.spikeError = String(e.stack || e); });
