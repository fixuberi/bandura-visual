import { computed, signal, type Provider } from '@angular/core';
import { ScanImport, type ScanResult } from '../scan/scan-import';
import { RecordingRecognizer, type RecordingResult } from '../transcription/recording-recognizer';

type Phase = 'idle' | 'picking' | 'running';

/** A recognition job a spec drives: a start → 'picking' (the OS dialog), `run()` = pages / a file were chosen, `end(result)`. */
export function fakeJob<R>(progress: string) {
  const phase = signal<Phase>('idle');
  /** The argument of each start. */
  const calls: unknown[] = [];
  let settle: (r: R) => void = () => undefined;
  return {
    phase,
    calls,
    progressText: computed(() => (phase() === 'running' ? progress : '')),
    start(arg?: unknown): Promise<R> {
      calls.push(arg);
      phase.set('picking');
      return new Promise<R>((resolve) => (settle = resolve));
    },
    run: () => phase.set('running'),
    end(r: R): void {
      phase.set('idle');
      settle(r);
    },
  };
}

/**
 * Stand-ins for ScanImport and RecordingRecognizer, for specs of OpenFlow's UI (app/open). `cancel` is a plain method:
 * spy on it through TestBed.inject. `recBusy` = RecordingRecognizer.busy ('calibrate' blocks every start).
 */
export function fakeRecognition(desktop = true) {
  const scan = fakeJob<ScanResult>('Розпізнаю сторінку 1 з 2…');
  const recording = fakeJob<RecordingResult>('Розпізнаю: ноти, 40%');
  const recBusy = signal<'calibrate' | 'transcribe' | null>(null);
  const providers: Provider[] = [
    {
      provide: ScanImport,
      useValue: {
        available: desktop,
        phase: scan.phase,
        busy: computed(() => scan.phase() !== 'idle'),
        progressText: scan.progressText,
        open: (options: unknown) => scan.start(options),
        cancel: () => undefined,
        alignAfterLoad: () => true,
      },
    },
    {
      provide: RecordingRecognizer,
      useValue: {
        busy: recBusy,
        phase: recording.phase,
        progressText: recording.progressText,
        openRecording: () => {
          recBusy.set('transcribe');
          return recording.start().finally(() => recBusy.set(null));
        },
        cancel: () => undefined,
      },
    },
  ];
  return { scan, recording, recBusy, providers };
}
