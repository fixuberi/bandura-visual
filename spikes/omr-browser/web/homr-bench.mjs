// Model-only microbenchmark of homr's 3 ONNX models in onnxruntime-web.
// Dummy inputs; shapes/call counts mirror one native homr run on tabi.jpg
// (segnet 6 batch calls, encoder 4 staffs, decoder 608 steps). No Python here.
import * as ort from './node_modules/onnxruntime-web/dist/ort.all.min.mjs';

const q = new URLSearchParams(location.search);
const ep = q.get('ep') || 'wasm';
const decEp = q.get('dec') || 'wasm';
ort.env.wasm.wasmPaths = new URL('./node_modules/onnxruntime-web/dist/', location.href).href;
const now = () => performance.now() / 1000;

async function session(name, eps) {
  const s = now();
  const sess = await ort.InferenceSession.create(`./models/homr/${name}.onnx`, { executionProviders: eps });
  return [sess, now() - s];
}
const f32 = (shape, v = 0.5) => new ort.Tensor('float32', new Float32Array(shape.reduce((a, b) => a * b, 1)).fill(v), shape);
const i64 = (shape, v = 0) => new ort.Tensor('int64', new BigInt64Array(shape.reduce((a, b) => a * b, 1)).fill(BigInt(v)), shape);

async function main() {
  const r = { ep, decEp };
  const gpuEps = ep === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm'];
  const [seg, segLoad] = await session('segnet', gpuEps);
  const [enc, encLoad] = await session('encoder', gpuEps);
  const [dec, decLoad] = await session('decoder', decEp === 'webgpu' ? ['webgpu', 'wasm'] : ['wasm']);
  Object.assign(r, { segLoad, encLoad, decLoad });

  await seg.run({ input: f32([16, 3, 320, 320]) }); // warm-up
  let s = now();
  for (let i = 0; i < 6; i++) await seg.run({ input: f32([16, 3, 320, 320]) });
  r.segnet_6x16 = now() - s;

  await enc.run({ input: f32([1, 1, 256, 1280]) });
  s = now();
  let ctx;
  for (let i = 0; i < 4; i++) ctx = (await enc.run({ input: f32([1, 1, 256, 1280]) })).output;
  r.encoder_4 = now() - s;
  const context = new ort.Tensor('float32', ctx.location === 'cpu' ? ctx.data : await ctx.getData(), ctx.dims);

  // Decoder: real KV growth (cache_out -> cache_in), 152 steps x 4 staffs = 608.
  const feeds0 = { rhythms: i64([1, 1], 1), pitchs: i64([1, 1], 1), lifts: i64([1, 1], 1),
    articulations: i64([1, 1], 1), slurs: i64([1, 1], 1) };
  const nCache = dec.inputNames.filter((n) => n.startsWith('cache_in')).length;
  const extra = dec.inputNames.filter((n) => !(n in feeds0) && !n.startsWith('cache_in') && !['context', 'cache_len'].includes(n));
  r.decoder_extra_inputs = extra;
  r.decoder_outputs = dec.outputNames.slice(0, 9);
  const ctx1 = new ort.Tensor('float32', context.data.slice(0, 512), [1, 1, 512]);
  s = now();
  let steps = 0;
  for (let staff = 0; staff < 4; staff++) {
    let cache = Array.from({ length: nCache }, () => f32([1, 8, 0, 64], 0));
    for (let step = 0; step < 152; step++) {
      const feeds = { ...feeds0, context: step === 0 ? context : ctx1, cache_len: i64([1], step) };
      for (const n of extra) feeds[n] = i64([1, 1], 1);
      cache.forEach((c, i) => { feeds[`cache_in${i}`] = c; });
      const out = await dec.run(feeds);
      cache = dec.outputNames.filter((n) => n.startsWith('cache_out')).map((n) => out[n]);
      steps++;
    }
  }
  r.decoder_steps = steps;
  r.decoder_total = now() - s;
  r.models_total = r.segnet_6x16 + r.encoder_4 + r.decoder_total;
  window.spikeResult = r;
  console.log(JSON.stringify(r));
}
main().catch((e) => { console.log('ERROR ' + (e.stack || e)); window.spikeError = String(e.stack || e); });
