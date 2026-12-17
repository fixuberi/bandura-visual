import { MY_BANDURA } from '../../../core/instrument';
import { fakeCalibration } from '../../testing/banduras';
import { DspCancelled, isDspCancelled, runTranscription } from './dsp-client';

/** jsdom has no Worker: the job runs inline; an abort rejects at once and the job's reply is dropped. */
describe('runTranscription abort', () => {
  const samples = new Float32Array(48000);
  const run = (signal: AbortSignal) => runTranscription(samples, 48000, MY_BANDURA, fakeCalibration(MY_BANDURA), 't', undefined, signal);

  it('an already aborted signal → DspCancelled', async () => {
    const c = new AbortController();
    c.abort();
    const e = await run(c.signal).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(DspCancelled);
    expect(isDspCancelled(e)).toBe(true);
    expect(isDspCancelled(new Error('x'))).toBe(false);
  });

  it('an abort while the job runs → DspCancelled', async () => {
    const c = new AbortController();
    const job = run(c.signal);
    c.abort();
    await expect(job).rejects.toBeInstanceOf(DspCancelled);
  });
});
