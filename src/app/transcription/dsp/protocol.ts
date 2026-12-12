import type { CalibrationResult, RecordingCalibration, TranscribePhase } from '../../../core/recognition/recording';
import type { Score } from '../../../core/score';

/** Messages between the app and dsp.worker.ts. One job per worker; PCM is copied in (the take stays usable). */
export type DspJob =
  | { readonly kind: 'calibrate'; readonly samples: Float32Array; readonly sampleRate: number }
  | {
      readonly kind: 'transcribe';
      readonly samples: Float32Array;
      readonly sampleRate: number;
      readonly calibration: RecordingCalibration;
      readonly title: string;
    };

export interface TranscribeOutcome {
  readonly score: Score;
  /** Onsets found (the Score may have a few fewer: one string twice within 20 ms = one note). */
  readonly onsets: number;
  readonly audioSeconds: number;
}

export type DspReply =
  | { readonly kind: 'progress'; readonly phase: TranscribePhase; readonly fraction: number }
  | { readonly kind: 'calibrated'; readonly result: CalibrationResult; readonly seconds: number }
  | { readonly kind: 'transcribed'; readonly result: TranscribeOutcome; readonly seconds: number }
  | { readonly kind: 'error'; readonly message: string };
