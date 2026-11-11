import { installCaptureProcessor } from './processor';

/** Worklet module text for the capture processor (same Blob-URL technique as playback/worklet/source.ts). */
export function captureWorkletSource(): string {
  return `(${installCaptureProcessor})({
  registerProcessor: (name, ctor) => registerProcessor(name, ctor),
  AudioWorkletProcessor: AudioWorkletProcessor,
});
`;
}

let url: string | null = null;

/** Blob URL of the capture worklet module, created once per page. */
export function captureWorkletUrl(): string {
  url ??= URL.createObjectURL(new Blob([captureWorkletSource()], { type: 'text/javascript' }));
  return url;
}
