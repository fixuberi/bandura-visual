/**
 * Worklet bundling: the worklet module is a string built at runtime from the SAME compiled functions the unit
 * tests exercise (Function.prototype.toString), loaded through a Blob URL.
 *
 * Why: the Angular esbuild builder has no AudioWorklet entry point (`new URL('./x.js', import.meta.url)` is
 * only handled for Web Workers), and a hand-written file in public/ would duplicate the DSP in untyped,
 * untested JS. A Blob URL needs no build config, no extra file next to index.html and no path that differs
 * between `ng serve`, `ng build` and Electron's file:// / custom protocol.
 *
 * Rule that keeps it working after minification: every stringified function is self-contained — it reaches
 * other parts only through its parameters (`kit`, `scope`) whose PROPERTY names minifiers keep. Local names
 * may be renamed freely. worklet/processor.spec.ts evaluates this exact source in a fake worklet scope.
 * (Electron CSP note: if a Content-Security-Policy is added later, `script-src` must allow `blob:`.)
 */
import { createWindower } from '../schedule/window';
import { createClick } from '../synth/click';
import { createSopilka } from '../synth/sopilka';
import { createString } from '../synth/string';
import { createEngine, installProcessor } from './processor';

export function workletSource(): string {
  return `(${installProcessor})(
  {
    createEngine: (${createEngine}),
    createWindower: (${createWindower}),
    createString: (${createString}),
    createClick: (${createClick}),
    createSopilka: (${createSopilka}),
  },
  {
    registerProcessor: (name, ctor) => registerProcessor(name, ctor),
    AudioWorkletProcessor: AudioWorkletProcessor,
    sampleRate: sampleRate,
    currentFrame: () => currentFrame,
  },
);
`;
}

let url: string | null = null;

/** Blob URL of the worklet module, created once per page. */
export function workletUrl(): string {
  url ??= URL.createObjectURL(new Blob([workletSource()], { type: 'text/javascript' }));
  return url;
}
