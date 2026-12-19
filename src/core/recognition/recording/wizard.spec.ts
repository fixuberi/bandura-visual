import { RECORDINGS_DIR, repoFile } from '../../fixtures/load';
import { createInstrument, equalTemperedHz, layoutPrior, MY_BANDURA, referenceHz, suggestNotes } from '../../instrument';
import { decodeWav, type Recording } from '../../recording';
import { matchTruth } from './evaluate/match-truth';
import {
  calibrateStrings,
  calibrationFromStrings,
  checkCalibration,
  measureString,
  oneTakeStrings,
  transcribeRecording,
  type CalibrationResult,
  type StringMeasurement,
  type StringTake,
} from './index';

/**
 * The bandura wizard's core (BV-14): one take per string (`measureString`) and the calibration built from them
 * (`calibrationFromStrings`), checked against the one-take path on the same recording. A "take" here is a cut of
 * strings-1-21.wav around one pluck, starting on a multiple of the STFT hop, so its frames line up with the whole take's
 * (critic #9). Cuts keep the previous string ringing; they do not reproduce mic start-up.
 */
const SLOW = 120_000;
const HOP = 256;
const T = MY_BANDURA.transposition;
const myBandura = createInstrument(MY_BANDURA);
const wav = (name: string): Recording => decodeWav(repoFile(`${RECORDINGS_DIR}/${name}.wav`));
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const cosine = (a: readonly number[], b: readonly number[]) => {
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i++) [ab, aa, bb] = [ab + a[i] * b[i], aa + a[i] ** 2, bb + b[i] ** 2];
  return ab / Math.sqrt(aa * bb);
};
const ok = (m: StringTake): StringMeasurement => {
  if (m.kind !== 'ok') throw new Error(`expected a measurement, got ${m.kind}`);
  return m;
};

describe('bandura wizard: a take per string', () => {
  let strings: Recording;
  let sr: number;
  let one: CalibrationResult;
  /** `pre` s before the pluck (start on a hop multiple) … `post` s after it. */
  let cut: (order: number, pre?: number, post?: number) => { y: Float32Array; start: number };
  let measured: StringMeasurement[];

  beforeAll(() => {
    strings = wav('strings-1-21');
    sr = strings.sampleRate;
    one = calibrateStrings(strings.samples, sr, myBandura);
    cut = (order, pre = 0.5, post = 1.6) => {
      const t = one.strings[order - 1].onset!;
      const start = Math.floor(((t - pre) * sr) / HOP) * HOP;
      return { y: strings.samples.slice(start, Math.min(strings.samples.length, Math.trunc((t + post) * sr))), start: start / sr };
    };
    measured = one.strings.map((s) => ok(measureString(cut(s.order).y, sr, layoutPrior(s.order, T))));
  }, SLOW);

  it('measures each string as the one-take calibration did: Hz < 1 cent, template cosine ≥ 0.999, same pluck ±1 ms', () => {
    expect(one.problems).toEqual([]);
    measured.forEach((m, i) => {
      const s = one.strings[i];
      expect(Math.abs(cents(m.hz, s.hz!))).toBeLessThan(1);
      expect(cosine(m.template, one.calibration!.strings[i].template)).toBeGreaterThanOrEqual(0.999);
      expect(Math.abs(m.onset - (s.onset! - cut(s.order).start))).toBeLessThanOrEqual(0.001 + 1e-9);
      expect(m).toMatchObject({ sampleRate: 48000, grid: one.calibration!.grid });
    });
  });

  it('finds the string with its prior ±5 semitones off (±600-cent window, W13)', () => {
    for (const shift of [-500, 500]) {
      one.strings.forEach((s) => {
        const m = ok(measureString(cut(s.order).y, sr, layoutPrior(s.order, T) * 2 ** (shift / 1200)));
        expect(Math.abs(cents(m.hz, s.hz!))).toBeLessThan(1);
      });
    }
  }, SLOW);

  it('suggests the MY_BANDURA notes; referenceHz at the take offset = ET − 31.1 cents (W3)', () => {
    const { notes, offsetCents } = suggestNotes(measured.map((m) => m.hz), T);
    expect(notes.map((n) => n?.writtenMidi)).toEqual(MY_BANDURA.strings.map((s) => s.writtenMidi));
    expect(notes.some((n) => n?.clash)).toBe(false);
    expect(offsetCents).toBeCloseTo(-31.1, 5);
    for (const s of MY_BANDURA.strings) expect(cents(referenceHz(s.writtenMidi, T, offsetCents), equalTemperedHz(s.writtenMidi, T))).toBeCloseTo(-31.1, 6);
  });

  it('calibrationFromStrings: the stored format, against the final def (X4, X8)', () => {
    const cal = calibrationFromStrings(MY_BANDURA, measured);
    expect(checkCalibration(JSON.parse(JSON.stringify(cal)))).toEqual(cal);
    expect(cal).toMatchObject({ version: 1, instrumentId: 'my-bandura', sampleRate: 48000, grid: one.calibration!.grid });
    cal.strings.forEach((s, i) => {
      expect(s).toMatchObject({ stringId: `s${i + 1}`, order: i + 1, presetHz: MY_BANDURA.strings[i].referenceHz, hz: measured[i].hz, onset: measured[i].onset });
      expect(s.cents).toBeCloseTo(cents(s.hz, s.presetHz), 9);
    });
    // The final def decides presetHz: another reference moves cents, not hz.
    const et = { ...MY_BANDURA, id: 'new', strings: MY_BANDURA.strings.map((s) => ({ ...s, referenceHz: equalTemperedHz(s.writtenMidi, T) })) };
    const other = calibrationFromStrings(et, measured);
    expect(other.instrumentId).toBe('new');
    expect(other.strings.map((s) => s.hz)).toEqual(cal.strings.map((s) => s.hz));
    expect(other.strings[0].presetHz).toBe(equalTemperedHz(38, T));
  });

  it('calibrationFromStrings throws (Ukrainian) on a missing string, a count ≠ 21, a bad def (another sample rate: no throw, X12)', () => {
    expect(() => calibrationFromStrings(MY_BANDURA, measured.slice(0, 20))).toThrow(/21 виміряних струн/);
    expect(() => calibrationFromStrings(MY_BANDURA, measured.map((m, i) => (i === 4 || i === 6 ? null : m)))).toThrow(/не виміряно струни 5, 7/);
    const at44 = { ...measured[2], sampleRate: 44100, grid: { hzStart: 0, hzStep: 44100 / 4096 } };
    expect(() => calibrationFromStrings(MY_BANDURA, measured.map((m, i) => (i === 2 ? at44 : m)))).not.toThrow(); // X12: interpolated, no longer rejected
    expect(() => calibrationFromStrings({ ...MY_BANDURA, strings: MY_BANDURA.strings.slice(1) }, measured)).toThrow(/бандура/);
  });

  it('X12: a take at another sample rate is interpolated onto the grid of the first take (template cosine ≥ 0.99, same Hz)', () => {
    const { y } = cut(3);
    const n = Math.floor((y.length * 44100) / sr);
    const y44 = Float32Array.from({ length: n }, (_, k) => {
      const p = (k * sr) / 44100;
      const i = Math.floor(p);
      return i + 1 < y.length ? y[i] + (y[i + 1] - y[i]) * (p - i) : y[i];
    });
    const m44 = ok(measureString(y44, 44100, layoutPrior(3, T)));
    expect(m44.sampleRate).toBe(44100);
    expect(m44.template.length).not.toBe(measured[2].template.length);
    const cal = calibrationFromStrings(MY_BANDURA, measured.map((m, i) => (i === 2 ? m44 : m)));
    expect(cal).toMatchObject({ sampleRate: 48000, grid: one.calibration!.grid });
    expect(cal.strings[2].template).toHaveLength(measured[2].template.length);
    expect(cal.strings[2].hz).toBe(m44.hz);
    expect(Math.abs(cents(m44.hz, measured[2].hz))).toBeLessThan(2);
    expect(cosine(cal.strings[2].template, measured[2].template)).toBeGreaterThanOrEqual(0.99);
    expect(Math.hypot(...cal.strings[2].template)).toBeCloseTo(1, 9);
    expect(cal.strings[3].template).toEqual(measured[3].template);
  });

  it('oneTakeStrings (W9): the one-take rows as per-string measurements, same Hz, onset and template', () => {
    const rows = oneTakeStrings(strings.samples, sr, one);
    expect(rows).toHaveLength(21);
    rows.forEach((m, i) => {
      const c = one.calibration!.strings[i];
      expect(m).toEqual({ kind: 'ok', onset: c.onset, hz: c.hz, template: c.template, grid: one.calibration!.grid, sampleRate: sr });
    });
    const bad = { ...one, strings: one.strings.map((s, i) => (i === 4 ? { ...s, ok: false } : s)) };
    expect(oneTakeStrings(strings.samples, sr, bad).map((m, i) => (m ? null : i + 1)).filter(Boolean)).toEqual([5]);
  });

  it('transcription parity: chords.wav with the wizard calibration ≈ the one-take one (≥ 98 % onsets ±1.5 ms)', () => {
    const chords = wav('chords');
    const ref = transcribeRecording(chords.samples, chords.sampleRate, one.calibration!, { instrument: myBandura });
    const wiz = transcribeRecording(chords.samples, chords.sampleRate, calibrationFromStrings(MY_BANDURA, measured), { instrument: myBandura });
    const near = matchTruth(ref.onsets, wiz.onsets, [], 0.0015);
    console.info(`[BV-14] chords: ${near.found} of ${ref.onsets.length} onsets the same (±1,5 мс), wizard ${wiz.onsets.length}`);
    expect(near.found).toBeGreaterThanOrEqual(Math.floor(ref.onsets.length * 0.98));
    expect(Math.abs(wiz.onsets.length - ref.onsets.length)).toBeLessThanOrEqual(Math.ceil(ref.onsets.length * 0.02));
  }, SLOW);

  describe('takes that are not one clean pluck (X2)', () => {
    /** `a` with `b` added from `at` s on. */
    const mix = (a: Float32Array, b: Float32Array, at: number) => {
      const y = a.slice();
      const off = Math.trunc(at * sr);
      for (let k = 0; k < b.length && off + k < y.length; k++) y[off + k] += b[k];
      return y;
    };

    it('silence or room noise → no-pluck', () => {
      expect(measureString(new Float32Array(3 * sr), sr, 200).kind).toBe('no-pluck');
      let seed = 1;
      const noise = Float32Array.from({ length: 3 * sr }, () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5) * 0.0035); // ≈ −60 dBFS
      expect(measureString(noise, sr, 200).kind).toBe('no-pluck');
    });

    it('a pluck in the first 0.15 s (mic start-up) does not count', () => {
      expect(measureString(cut(10, 0.1).y, sr, layoutPrior(10, T)).kind).toBe('no-pluck');
    });

    it('two plucks of similar level, 1–1.2 s apart → two-plucks', () => {
      for (const [a, gap] of [[1, 1.0], [10, 1.0], [15, 1.2]]) {
        const y = mix(cut(a, 0.5, 2.6).y, cut(a + 1, 0, 1.6).y, 0.5 + gap);
        expect(measureString(y, sr, layoutPrior(a, T)).kind).toBe('two-plucks');
      }
    });

    it('a late pluck: at 2.8 s of a 3 s take it is rejected (no 0.6 s after it); at 2.2 s it is measured from 0.6 s', () => {
      const late = (at: number) => {
        const t = one.strings[9].onset!;
        const start = Math.floor(((t - at) * sr) / HOP) * HOP;
        return measureString(strings.samples.slice(start, start + 3 * sr), sr, layoutPrior(10, T));
      };
      expect(late(2.8).kind).toBe('no-pluck');
      expect(Math.abs(cents(ok(late(2.2)).hz, one.strings[9].hz!))).toBeLessThan(10);
    });

    it('mains hum 50 / 100 / 150 Hz at −36 dB under the peak, on string 1 (its window holds 50 Hz) → same Hz', () => {
      const { y } = cut(1);
      let peak = 0;
      for (const v of y) peak = Math.max(peak, Math.abs(v));
      const amp = peak * 10 ** (-36 / 20);
      const hum = y.map((v, k) => v + amp * [50, 100, 150].reduce((s, f) => s + Math.sin((2 * Math.PI * f * k) / sr), 0));
      expect(Math.abs(cents(ok(measureString(hum, sr, layoutPrior(1, T))).hz, measured[0].hz))).toBeLessThan(0.5);
    });
  });
});
