/**
 * The audio-thread side of recording: an AudioWorkletProcessor that copies its mono input into Float32 chunks and
 * posts them to the main thread (buffer transferred, no copy). Nothing is processed — the samples are the
 * microphone's, bit for bit as the browser delivers them.
 *
 *   main → worklet  flush    "post what you have buffered, then answer `flushed`"   (on stop)
 *   worklet → main  chunk    CHUNK_FRAMES samples (the last one after a flush may be shorter)
 *                   flushed  every earlier chunk has been posted
 *
 * `installCaptureProcessor` MUST stay self-contained (see playback/worklet/source.ts): it reaches the worklet
 * scope only through `scope`, and uses no class fields / spread / `??` that a compiler could turn into helpers.
 */
export const CAPTURE_PROCESSOR_NAME = 'bandura-capture';
/** ≈ 21 ms at 48 kHz: short enough for a lively level meter, long enough to keep message traffic low. */
export const CAPTURE_CHUNK_FRAMES = 1024;

export type ToCapture = { type: 'flush' };
export type FromCapture = { type: 'chunk'; samples: Float32Array } | { type: 'flushed' };

/** The AudioWorkletGlobalScope pieces the processor needs (faked in tests). */
export interface CaptureScope {
  registerProcessor(name: string, ctor: unknown): void;
  AudioWorkletProcessor: unknown;
}

interface CaptureBase {
  port: {
    postMessage(m: FromCapture, transfer?: Transferable[]): void;
    onmessage: ((e: { data: ToCapture }) => void) | null;
  };
}

export function installCaptureProcessor(scope: CaptureScope): void {
  const chunkFrames = 1024; // = CAPTURE_CHUNK_FRAMES (a module constant would be an outer identifier)
  let buf = new Float32Array(chunkFrames);
  let fill = 0;

  class CaptureProcessor extends (scope.AudioWorkletProcessor as new () => CaptureBase) {
    constructor() {
      super();
      this.port.onmessage = (e) => {
        if (e.data.type === 'flush') {
          this.emit();
          this.port.postMessage({ type: 'flushed' });
        }
      };
    }

    emit(): void {
      if (!fill) return;
      const out = fill === chunkFrames ? buf : buf.slice(0, fill);
      this.port.postMessage({ type: 'chunk', samples: out }, [out.buffer]);
      buf = new Float32Array(chunkFrames);
      fill = 0;
    }

    process(inputs: Float32Array[][]): boolean {
      const input = inputs[0] && inputs[0][0];
      const n = input ? input.length : 128; // no input connected: keep the timeline with silence
      let i = 0;
      while (i < n) {
        const take = Math.min(n - i, chunkFrames - fill);
        if (input) buf.set(input.subarray(i, i + take), fill);
        fill += take;
        i += take;
        if (fill === chunkFrames) this.emit();
      }
      return true;
    }
  }
  scope.registerProcessor('bandura-capture', CaptureProcessor); // = CAPTURE_PROCESSOR_NAME
}
