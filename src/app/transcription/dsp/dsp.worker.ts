// Web Worker: the DSP of core/recognition/recording off the UI thread (≈ 1.5 s per minute of audio). Bundled by the
// Angular builder from `new Worker(new URL('./dsp.worker', import.meta.url), { type: 'module' })` into a same-origin
// file, so the strict CSP (worker-src 'self') allows it under app:// and on the dev server. Typed with the DOM lib
// (the app tsconfig): addEventListener / postMessage(message) are the worker globals here.
import type { DspJob } from './protocol';
import { runJob } from './run-job';

addEventListener('message', (e: MessageEvent<DspJob>) => runJob(e.data, (reply) => postMessage(reply)));
