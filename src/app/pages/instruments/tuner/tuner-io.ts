import { InjectionToken } from '@angular/core';
import { listInputs, startListening, type InputDevice, type ListeningSession } from '../../../../core/recording';

/**
 * The tuner's way out of the renderer: the microphone, live (core/recording `startListening`: every capture chunk to
 * `onSamples`, nothing kept). A token so specs feed their own chunks; the app uses `REAL_TUNER_IO`.
 */
export interface TunerIo {
  listInputs(): Promise<InputDevice[]>;
  startListening(options: { deviceId?: string; onSamples: (samples: Float32Array) => void; onLost?: () => void }): Promise<ListeningSession>;
}

export const REAL_TUNER_IO: TunerIo = { listInputs, startListening };

export const TUNER_IO = new InjectionToken<TunerIo>('TUNER_IO', { providedIn: 'root', factory: () => REAL_TUNER_IO });
