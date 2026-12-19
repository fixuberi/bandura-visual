import { createInstrument } from '../../../core/instrument';
import { calibrateStrings, measureString, oneTakeStrings, transcribeRecording } from '../../../core/recognition/recording';
import type { DspJob, DspReply } from './protocol';

/** The job itself, the same in the worker and on the main thread (fallback where there is no Worker, e.g. tests). */
export function runJob(job: DspJob, reply: (r: DspReply) => void): void {
  const t0 = performance.now();
  const seconds = () => Math.round(performance.now() - t0) / 1000;
  try {
    if (job.kind === 'calibrate') {
      const result = calibrateStrings(job.samples, job.sampleRate, createInstrument(job.instrument));
      reply({ kind: 'calibrated', result, strings: oneTakeStrings(job.samples, job.sampleRate, result), seconds: seconds() });
    } else if (job.kind === 'measure-string') {
      const take = measureString(job.samples, job.sampleRate, job.priorHz, job.searchCents);
      reply({ kind: 'measured', take, seconds: seconds() });
    } else {
      let last = -1;
      const tr = transcribeRecording(job.samples, job.sampleRate, job.calibration, {
        instrument: createInstrument(job.instrument, job.calibration),
        title: job.title,
        onProgress: (phase, fraction) => {
          const pct = Math.floor(fraction * 100);
          if (pct === last) return;
          last = pct;
          reply({ kind: 'progress', phase, fraction });
        },
      });
      reply({ kind: 'transcribed', result: { score: tr.score, onsets: tr.onsets.length, audioSeconds: tr.audioSeconds }, seconds: seconds() });
    }
  } catch (e) {
    reply({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
  }
}
