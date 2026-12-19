/**
 * core/recording — records the user's playing from a microphone / audio interface (F15). The result is the RAW
 * signal: that is what the later transcription needs, so nothing is "improved" on the way.
 *
 *   startRecording({deviceId})                                   (this file, main thread)
 *     getUserMedia  echoCancellation / noiseSuppression / autoGainControl OFF, mono   → MediaStream
 *     AudioContext at the input's own sample rate (track.getSettings().sampleRate; the default context would
 *                   run at the OUTPUT device's rate and resample the microphone)
 *     MediaStreamSource ─► AudioWorkletNode (capture/processor.ts, from a Blob URL: capture/source.ts)
 *                          └─ nothing is connected to ctx.destination, so nothing is heard while recording
 *     worklet ── chunk {Float32Array} ──► main: chunks[] + peak since last level() + sticky clipped flag
 *   session.stop(): flush message → last chunk → close everything → assemble(chunks) → Recording
 *
 *   startListening({deviceId, onSamples})                        (live tuner, BV-16)
 *     the same capture (shared `openCapture`), but each chunk goes to onSamples and NOTHING is kept; level() = RMS
 *     of the latest chunk; stop() is synchronous and idempotent (no flush: the tail is of no use to a live reader)
 *
 *   capture/   how samples are taken: processor (audio thread), source (Blob URL), signal (peak / meter / assemble)
 *   wav/       how a Recording is stored: encodeWav / decodeWav (24-bit PCM mono)
 *
 * A recording session keeps the whole take in memory (Float32; ≈ 11.5 MB per minute at 48 kHz).
 */
import { CAPTURE_PROCESSOR_NAME, type FromCapture, type ToCapture } from './capture/processor';
import { captureWorkletUrl } from './capture/source';
import { CLIP_LEVEL, assemble, peakOf, rmsOf } from './capture/signal';

export { encodeWav, decodeWav } from './wav/wav';
export { meterFraction } from './capture/signal';

export interface Recording {
  readonly sampleRate: number;
  /** Mono, nominally within [-1, 1]. */
  readonly samples: Float32Array;
  /** Seconds. */
  readonly duration: number;
}

export interface InputDevice {
  readonly deviceId: string;
  /** Empty until the user has granted microphone permission once. */
  readonly label: string;
}

export interface Level {
  /** Largest |sample| since the previous `level()` call, 0..1. */
  readonly peak: number;
  /** True once any sample reached full scale during this take (sticky). */
  readonly clipped: boolean;
}

/** What the browser actually gave us (for the user to see that the signal is raw). */
export interface CaptureInfo {
  readonly sampleRate: number;
  readonly deviceLabel: string;
  readonly echoCancellation: boolean | undefined;
  readonly noiseSuppression: boolean | undefined;
  readonly autoGainControl: boolean | undefined;
}

export interface RecordingSession {
  readonly info: CaptureInfo;
  /** Cheap; call it every frame. */
  level(): Level;
  /** Seconds captured so far. */
  elapsed(): number;
  /** Finishes the take and releases the microphone. */
  stop(): Promise<Recording>;
  /** Throws the take away and releases the microphone. */
  cancel(): void;
}

export type RecordingErrorKind = 'permission' | 'no-device' | 'other';

export class RecordingError extends Error {
  constructor(
    readonly kind: RecordingErrorKind,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'RecordingError';
  }
}

export async function listInputs(): Promise<InputDevice[]> {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all.filter((d) => d.kind === 'audioinput').map((d) => ({ deviceId: d.deviceId, label: d.label }));
}

interface OpenCapture {
  readonly info: CaptureInfo;
  /** Rate the context really runs at. */
  readonly sampleRate: number;
  /** Message to the worklet. */
  post(m: ToCapture): void;
  /** Idempotent: detaches the worklet, stops the tracks, closes the context. `onLost` never fires after it. */
  close(): void;
}

/** The raw capture shared by recording and listening: mic → context at the input's rate → capture worklet. */
async function openCapture(options: {
  deviceId?: string;
  onMessage: (m: FromCapture) => void;
  onLost?: () => void;
}): Promise<OpenCapture> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: options.deviceId ? { exact: options.deviceId } : undefined,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: { ideal: 1 },
      },
    });
  } catch (e) {
    const name = (e as { name?: string }).name;
    throw new RecordingError(
      name === 'NotAllowedError' || name === 'SecurityError'
        ? 'permission'
        : name === 'NotFoundError' || name === 'OverconstrainedError' || name === 'NotReadableError'
          ? 'no-device'
          : 'other',
      e,
    );
  }

  const track = stream.getAudioTracks()[0];
  const settings = track.getSettings();
  let ctx: AudioContext | null = null;
  const release = () => {
    stream.getTracks().forEach((t) => t.stop());
    if (ctx && ctx.state !== 'closed') void ctx.close();
  };

  let source: MediaStreamAudioSourceNode;
  let node: AudioWorkletNode;
  try {
    ctx = new AudioContext(settings.sampleRate ? { sampleRate: settings.sampleRate } : undefined);
    await ctx.audioWorklet.addModule(captureWorkletUrl());
    source = ctx.createMediaStreamSource(stream);
    node = new AudioWorkletNode(ctx, CAPTURE_PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    source.connect(node);
    await ctx.resume();
  } catch (e) {
    release();
    throw new RecordingError('other', e);
  }

  let closed = false;
  node.port.onmessage = (e: MessageEvent<FromCapture>) => options.onMessage(e.data);
  track.addEventListener('ended', () => {
    if (!closed) options.onLost?.();
  });

  return {
    info: {
      sampleRate: ctx.sampleRate,
      deviceLabel: track.label,
      echoCancellation: settings.echoCancellation,
      noiseSuppression: settings.noiseSuppression,
      autoGainControl: settings.autoGainControl,
    },
    sampleRate: ctx.sampleRate,
    post: (m) => node.port.postMessage(m),
    close() {
      if (closed) return;
      closed = true;
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      release();
    },
  };
}

export async function startRecording(options: { deviceId?: string; onLost?: () => void } = {}): Promise<RecordingSession> {
  const chunks: Float32Array[] = [];
  let total = 0;
  let peakSinceRead = 0;
  let clipped = false;
  let finished = false;
  let onFlushed: (() => void) | null = null;

  const cap = await openCapture({
    deviceId: options.deviceId,
    onLost: options.onLost,
    onMessage: (m) => {
      if (m.type === 'chunk') {
        chunks.push(m.samples);
        total += m.samples.length;
        const p = peakOf(m.samples);
        if (p > peakSinceRead) peakSinceRead = p;
        if (p >= CLIP_LEVEL) clipped = true;
      } else onFlushed?.();
    },
  });
  const sampleRate = cap.sampleRate;

  const teardown = () => {
    finished = true;
    cap.close();
  };

  return {
    info: cap.info,
    level() {
      const peak = peakSinceRead;
      peakSinceRead = 0;
      return { peak, clipped };
    },
    elapsed: () => total / sampleRate,
    async stop() {
      if (finished) throw new Error('Запис уже завершено');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1000); // worklet gone (device lost): keep what we have
        onFlushed = () => {
          clearTimeout(timer);
          resolve();
        };
        cap.post({ type: 'flush' });
      });
      teardown();
      const samples = assemble(chunks, total);
      return { sampleRate, samples, duration: samples.length / sampleRate };
    },
    cancel() {
      if (!finished) teardown();
    },
  };
}

export interface ListeningSession {
  readonly info: CaptureInfo;
  /** RMS of the most recent chunk (1024 frames ≈ 21 ms), linear 0..1 (full scale sine ≈ 0.707); 0 before the first. */
  level(): number;
  /** Idempotent. Releases the microphone; no callback fires afterwards. */
  stop(): void;
}

/**
 * Live raw capture for the tuner: every worklet chunk goes to `onSamples` (a fresh Float32Array, yours to keep or
 * drop) and nothing is stored here. Same signal and errors as `startRecording`.
 */
export async function startListening(options: {
  deviceId?: string;
  onSamples: (samples: Float32Array) => void;
  onLost?: () => void;
}): Promise<ListeningSession> {
  let rms = 0;
  const cap = await openCapture({
    deviceId: options.deviceId,
    onLost: options.onLost,
    onMessage: (m) => {
      if (m.type !== 'chunk') return;
      rms = rmsOf(m.samples);
      options.onSamples(m.samples);
    },
  });
  return { info: cap.info, level: () => rms, stop: () => cap.close() };
}
