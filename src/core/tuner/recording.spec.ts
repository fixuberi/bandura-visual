import { existsSync } from 'node:fs';
import { RECORDINGS_DIR, repoFile, SPIKE_S3_DIR } from '../fixtures/load';
import { MY_BANDURA, tunerTargets } from '../instrument';
import { measurePitch } from '../recognition/recording/calibration/measure-pitch';
import { decodeWav, type Recording } from '../recording';
import { estimatePitch, pitchNear, searchRange, windowSize } from './index';

/**
 * The estimator on the real take `strings-1-21.wav` (48 kHz, strings 1 → 21, ≈ 3 s apart). Truth =
 * spikes/recording-transcribe/out/calibration.json (onset + `measurePitch` Hz per string). Skipped without the WAV.
 */
const WAV = `${RECORDINGS_DIR}/strings-1-21.wav`;
const SLOW = 300_000;

interface Truth {
  string: number;
  onset: number;
  hz: number;
}
const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);
const signed = (v: number, d = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;

describe.skipIf(!existsSync(WAV))('tuner pitch: strings-1-21.wav', () => {
  let take: Recording;
  let truth: Truth[];
  let w: number;

  beforeAll(() => {
    take = decodeWav(repoFile(WAV));
    truth = (JSON.parse(new TextDecoder().decode(repoFile(`${SPIKE_S3_DIR}/out/calibration.json`))) as { strings: Truth[] }).strings;
    w = windowSize(take.sampleRate);
  }, SLOW);

  /** Samples up to `seconds` after the string's onset (the newest last), from the onset on. */
  const history = (s: Truth, seconds: number): Float32Array => {
    const on = Math.round(s.onset * take.sampleRate);
    return take.samples.subarray(on, on + Math.round(seconds * take.sampleRate));
  };
  const frameAt = (s: Truth, seconds: number): Float32Array => {
    const end = Math.round((s.onset + seconds) * take.sampleRate);
    return take.samples.subarray(end - w, end);
  };

  it('prior ±600 c: never off the string at +0.3 / +0.8 / +1.5 / +2.5 s (while above the gates)', () => {
    const wrong: string[] = [];
    const rows: string[] = [];
    let shown = 0;
    for (const s of truth) {
      const cells: string[] = [];
      for (const t of [0.3, 0.8, 1.5, 2.5]) {
        const e = estimatePitch(frameAt(s, t), take.sampleRate, { priorHz: s.hz, cents: 600 });
        if (!e) {
          cells.push('—');
          continue;
        }
        shown++;
        const c = cents(e.hz, s.hz);
        cells.push(signed(c));
        if (Math.abs(c) > 100) wrong.push(`s${s.string} +${t} s: ${signed(c)} c`);
      }
      rows.push(`s${s.string} ${cells.join('/')}`);
    }
    console.info(`[BV-16 pitch] prior mode, NSDF cents vs calibration Hz at +0.3/+0.8/+1.5/+2.5 s (— = gated), ${shown}/84 shown:\n  ${rows.join('  ')}`);
    expect(wrong).toEqual([]);
  });

  it('full range at +73 ms (window end): right string count logged', () => {
    const range = searchRange(tunerTargets(MY_BANDURA));
    const nearest = (hz: number) => truth.reduce((b, s) => (Math.abs(cents(hz, s.hz)) < Math.abs(cents(hz, b.hz)) ? s : b)).string;
    const bad: string[] = [];
    let right = 0;
    for (const s of truth) {
      const e = estimatePitch(frameAt(s, 0.073), take.sampleRate, range);
      if (e && nearest(e.hz) === s.string) right++;
      else bad.push(e ? `s${s.string}: ${signed(cents(e.hz, s.hz), 0)} c` : `s${s.string}: —`);
    }
    console.info(`[BV-16 pitch] full range at +73 ms: right string ${right}/21${bad.length ? ` (${bad.join(', ')})` : ''}`);
    expect(right).toBeGreaterThan(0);
  });

  it(
    'T5b: agrees with measurePitch over 0.2–1.5 s — refined mean within ±2 c per string (NSDF alone logged)',
    () => {
      // Per hop (every 100 ms), the truth is `measurePitch` (±150 c of the calibration Hz) on exactly the samples the
      // refine sees (the last ≤ 0.5 s since the onset), so the pitch's own drift during the decay cancels out.
      const sampleRate = take.sampleRate;
      const rows: string[] = [];
      const fails: string[] = [];
      let nsdfFails = 0;
      for (const s of truth) {
        const nsdf: number[] = [];
        const refined: number[] = [];
        const whole: number[] = [];
        const segment = measurePitch(history(s, 1.5).subarray(Math.round(0.2 * sampleRate)), sampleRate, s.hz);
        for (let t = 0.2; t <= 1.5 + 1e-9; t += 0.1) {
          const h = history(s, t);
          const r = pitchNear(h, sampleRate, w, s.hz);
          if (!r) continue;
          const tail = h.subarray(Math.max(0, h.length - Math.round(0.5 * sampleRate)));
          const hop = measurePitch(tail, sampleRate, s.hz);
          nsdf.push(cents(r.nsdfHz, hop));
          refined.push(cents(r.hz, hop));
          whole.push(cents(r.hz, segment));
        }
        const m = mean(refined);
        if (!(Math.abs(m) <= 2)) fails.push(`s${s.string}: ${signed(m)} c`);
        if (!(Math.abs(mean(nsdf)) <= 2)) nsdfFails++;
        rows.push(`s${s.string} ${signed(mean(nsdf))}/${signed(m)}/${signed(mean(whole))} (${refined.length})`);
      }
      console.info(
        `[BV-16 pitch] T5b mean cents vs measurePitch, NSDF / refined / refined vs one measurePitch of 0.2–1.5 s (hops):\n  ` +
          `${rows.join('  ')}\n  NSDF alone outside ±2 c on ${nsdfFails}/21 strings`,
      );
      expect(fails).toEqual([]);
    },
    SLOW,
  );
});
