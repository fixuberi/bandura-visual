import type { InstrumentDef } from '../../../core/instrument';
import type { CalibrationResult, RecordingCalibration, TranscribePhase } from '../../../core/recognition/recording';
import type { DspJob, DspReply, TranscribeOutcome } from './protocol';

export type Progress = (phase: TranscribePhase, fraction: number) => void;

/**
 * Runs a DSP job (calibration / transcription) in a fresh Web Worker that is terminated afterwards (its memory —
 * ≈ 25 MB per minute of audio — goes with it). Without Worker (unit tests in jsdom) the same code runs inline.
 * The PCM is copied into the worker (structured clone), so the caller's take stays usable.
 */
/** Against the strings' `referenceHz` of `instrument` (core/recognition/recording `calibrateStrings`). */
export function runCalibration(samples: Float32Array, sampleRate: number, instrument: InstrumentDef): Promise<{ result: CalibrationResult; seconds: number }> {
  return run({ kind: 'calibrate', samples, sampleRate, instrument }).then((r) => {
    if (r.kind !== 'calibrated') throw new Error('unexpected reply');
    return { result: r.result, seconds: r.seconds };
  });
}

export function runTranscription(
  samples: Float32Array,
  sampleRate: number,
  instrument: InstrumentDef,
  calibration: RecordingCalibration,
  title: string,
  progress?: Progress,
): Promise<{ result: TranscribeOutcome; seconds: number }> {
  return run({ kind: 'transcribe', samples, sampleRate, instrument, calibration, title }, progress).then((r) => {
    if (r.kind !== 'transcribed') throw new Error('unexpected reply');
    return { result: r.result, seconds: r.seconds };
  });
}

type Final = Exclude<DspReply, { kind: 'progress' } | { kind: 'error' }>;

function run(job: DspJob, progress?: Progress): Promise<Final> {
  return new Promise<Final>((resolve, reject) => {
    const onReply = (r: DspReply): boolean => {
      if (r.kind === 'progress') {
        progress?.(r.phase, r.fraction);
        return false;
      }
      if (r.kind === 'error') reject(new Error(r.message));
      else resolve(r);
      return true;
    };
    if (typeof Worker === 'undefined') {
      import('./run-job').then(({ runJob }) => runJob(job, onReply), reject);
      return;
    }
    const worker = new Worker(new URL('./dsp.worker', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<DspReply>) => {
      if (onReply(e.data)) worker.terminate();
    };
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      reject(new Error(e.message || 'обчислення у фоні не запустилось'));
    };
    worker.postMessage(job);
  });
}
