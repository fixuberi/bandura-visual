import { InjectionToken } from '@angular/core';
import type { InstrumentDef } from '../../core/instrument';
import type { CalibrationResult, StringMeasurement, StringTake } from '../../core/recognition/recording';
import { listInputs, startRecording, type InputDevice, type RecordingSession } from '../../core/recording';
import { runCalibration, runMeasureString } from '../transcription/dsp/dsp-client';

/**
 * The wizard's way out of the renderer: the microphone (core/recording, as the recorder uses it) and the DSP worker
 * (transcription/dsp). A token so specs swap the microphone and, where they want speed, the DSP; the app uses
 * `REAL_WIZARD_IO`.
 */
export interface WizardIo {
  listInputs(): Promise<InputDevice[]>;
  startRecording(options: { deviceId?: string; onLost?: () => void }): Promise<RecordingSession>;
  /** One string's take (DSP job `measure-string`). */
  measureString(samples: Float32Array, sampleRate: number, priorHz: number, searchCents: number): Promise<StringTake>;
  /** A take of strings 1 → 21 (DSP job `calibrate`): the result and its accepted rows as per-string measurements. */
  calibrate(
    samples: Float32Array,
    sampleRate: number,
    instrument: InstrumentDef,
  ): Promise<{ result: CalibrationResult; strings: readonly (StringMeasurement | null)[] }>;
}

export const REAL_WIZARD_IO: WizardIo = {
  listInputs,
  startRecording,
  measureString: (samples, sampleRate, priorHz, searchCents) => runMeasureString(samples, sampleRate, priorHz, searchCents).then((r) => r.take),
  calibrate: (samples, sampleRate, instrument) => runCalibration(samples, sampleRate, instrument).then(({ result, strings }) => ({ result, strings })),
};

export const WIZARD_IO = new InjectionToken<WizardIo>('WIZARD_IO', { providedIn: 'root', factory: () => REAL_WIZARD_IO });
