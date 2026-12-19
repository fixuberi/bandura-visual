import type { InstrumentDef } from '../../../core/instrument';
import type { CalibrationResult, RecordingCalibration, StringMeasurement, StringTake, TranscribePhase } from '../../../core/recognition/recording';
import type { DspJob, DspReply, TranscribeOutcome } from './protocol';

export type Progress = (phase: TranscribePhase, fraction: number) => void;

/** What a job rejects with after its AbortSignal fired (the worker is terminated); see isDspCancelled. */
export class DspCancelled extends Error {
  constructor() {
    super('обчислення скасовано');
    this.name = 'DspCancelled';
  }
}

export function isDspCancelled(e: unknown): e is DspCancelled {
  return e instanceof DspCancelled;
}

/**
 * Against the strings' `referenceHz` of `instrument` (core/recognition/recording `calibrateStrings`). `strings` = its
 * accepted rows as per-string measurements (`oneTakeStrings`, the wizard's fill).
 */
export function runCalibration(
  samples: Float32Array,
  sampleRate: number,
  instrument: InstrumentDef,
): Promise<{ result: CalibrationResult; strings: readonly (StringMeasurement | null)[]; seconds: number }> {
  return run({ kind: 'calibrate', samples, sampleRate, instrument }).then((r) => {
    if (r.kind !== 'calibrated') throw new Error('unexpected reply');
    return { result: r.result, strings: r.strings, seconds: r.seconds };
  });
}

/** The bandura wizard: one string's take → ok / no-pluck / two-plucks (core/recognition/recording `measureString`). */
export function runMeasureString(
  samples: Float32Array,
  sampleRate: number,
  priorHz: number,
  searchCents: number,
): Promise<{ take: StringTake; seconds: number }> {
  return run({ kind: 'measure-string', samples, sampleRate, priorHz, searchCents }).then((r) => {
    if (r.kind !== 'measured') throw new Error('unexpected reply');
    return { take: r.take, seconds: r.seconds };
  });
}

export function runTranscription(
  samples: Float32Array,
  sampleRate: number,
  instrument: InstrumentDef,
  calibration: RecordingCalibration,
  title: string,
  progress?: Progress,
  signal?: AbortSignal,
): Promise<{ result: TranscribeOutcome; seconds: number }> {
  return run({ kind: 'transcribe', samples, sampleRate, instrument, calibration, title }, progress, signal).then((r) => {
    if (r.kind !== 'transcribed') throw new Error('unexpected reply');
    return { result: r.result, seconds: r.seconds };
  });
}

/**
 * Runs a DSP job (`runCalibration` = a 1 → 21 take, `runMeasureString` = one wizard string, `runTranscription`) in a fresh Web Worker that is terminated afterwards (its memory —
 * ≈ 25 MB per minute of audio — goes with it). Without Worker (unit tests in jsdom) the same code runs inline.
 * The PCM is copied into the worker (structured clone), so the caller's take stays usable.
 * `signal` (transcription): aborting terminates the worker and rejects with DspCancelled; inline, the job runs on but
 * its reply is dropped.
 */
type Final = Exclude<DspReply, { kind: 'progress' } | { kind: 'error' }>;

function run(job: DspJob, progress?: Progress, signal?: AbortSignal): Promise<Final> {
  return new Promise<Final>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DspCancelled());
      return;
    }
    let worker: Worker | null = null;
    const onAbort = () => {
      worker?.terminate();
      reject(new DspCancelled());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const onReply = (r: DspReply): boolean => {
      if (signal?.aborted) return true; // already rejected
      if (r.kind === 'progress') {
        progress?.(r.phase, r.fraction);
        return false;
      }
      signal?.removeEventListener('abort', onAbort);
      if (r.kind === 'error') reject(new Error(r.message));
      else resolve(r);
      return true;
    };
    if (typeof Worker === 'undefined') {
      import('./run-job').then(({ runJob }) => runJob(job, onReply), reject);
      return;
    }
    const w = new Worker(new URL('./dsp.worker', import.meta.url), { type: 'module' });
    worker = w;
    w.onmessage = (e: MessageEvent<DspReply>) => {
      if (onReply(e.data)) w.terminate();
    };
    w.onerror = (e) => {
      e.preventDefault();
      w.terminate();
      signal?.removeEventListener('abort', onAbort);
      reject(new Error(e.message || 'обчислення у фоні не запустилось'));
    };
    w.postMessage(job);
  });
}
