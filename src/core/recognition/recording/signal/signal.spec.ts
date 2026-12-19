import { autocorrelate, periodicHann, realSpectrum, symmetricHann } from './fft';
import { findPeaks, percentile } from './peaks';
import { binRange, frameCount } from './stft';

describe('signal: FFT', () => {
  const naive = (x: number[], n: number, k: number) => {
    let re = 0;
    let im = 0;
    for (let i = 0; i < Math.min(n, x.length); i++) {
      re += x[i] * Math.cos((-2 * Math.PI * k * i) / n);
      im += x[i] * Math.sin((-2 * Math.PI * k * i) / n);
    }
    return Math.hypot(re, im);
  };

  it('|rfft| equals a direct DFT, with zero padding', () => {
    const x = Array.from({ length: 50 }, (_, i) => Math.sin(i * 0.7) + 0.3 * Math.cos(i * 2.1) + (i % 7) / 10);
    for (const n of [64, 128]) {
      const out = new Float64Array(n / 2 + 1);
      realSpectrum(x, n, out);
      for (let k = 0; k <= n / 2; k++) expect(out[k]).toBeCloseTo(naive(x, n, k), 9);
      const power = new Float64Array(n / 2 + 1);
      realSpectrum(x, n, power, true);
      expect(power[3]).toBeCloseTo(out[3] ** 2, 8);
    }
  });

  it('autocorrelate: signed, equals a time-domain sum (linear with n ≥ 2·len, circular below)', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (const len of [5, 64, 300, 2048]) {
      const x = Array.from({ length: len }, rand);
      let n = 4;
      while (n < 2 * len) n <<= 1;
      const lags = Math.min(len, n / 2 + 1);
      const out = new Float64Array(lags);
      autocorrelate(x, n, out);
      let negative = 0;
      for (let t = 0; t < lags; t++) {
        let r = 0;
        for (let j = 0; j + t < len; j++) r += x[j] * x[j + t];
        expect(out[t]).toBeCloseTo(r, 9);
        if (r < 0) negative++;
      }
      if (len > 5) expect(negative).toBeGreaterThan(0);
    }
    // n = len: circular, Σ x[j]·x[(j + τ) mod n]
    const x = Array.from({ length: 16 }, rand);
    const out = new Float64Array(9);
    autocorrelate(x, 16, out);
    for (let t = 0; t < 9; t++) {
      let r = 0;
      for (let j = 0; j < 16; j++) r += x[j] * x[(j + t) % 16];
      expect(out[t]).toBeCloseTo(r, 9);
    }
    expect(() => autocorrelate(x, 16, new Float64Array(10))).toThrow();
  });

  it('Hann windows: periodic (librosa) and symmetric (numpy)', () => {
    expect([...periodicHann(4)]).toEqual([0, 0.5, 1, 0.5].map((v) => expect.closeTo(v, 12)));
    expect([...symmetricHann(5)]).toEqual([0, 0.5, 1, 0.5, 0].map((v) => expect.closeTo(v, 12)));
  });

  it('STFT frames and the 50 Hz–4 kHz band at 48 kHz (centred frames like librosa)', () => {
    expect(frameCount(48000, 256)).toBe(188);
    expect(binRange(48000, 4096, 50, 4000)).toEqual({ lo: 5, hi: 341 });
  });
});

describe('signal: peaks (scipy find_peaks)', () => {
  it('local maxima, flat tops at their middle, never the edges', () => {
    expect(findPeaks([5, 1, 3, 1, 2, 2, 2, 1, 4])).toEqual([2, 5]);
    expect(findPeaks([0, 2, 2, 3])).toEqual([]); // rising plateau, then the edge
  });

  it('height, then distance: the highest peak wins its neighbourhood', () => {
    const x = [0, 3, 0, 5, 0, 1, 0, 0, 4, 0];
    expect(findPeaks(x, 2)).toEqual([1, 3, 8]);
    expect(findPeaks(x, 0, 3)).toEqual([3, 8]);
  });

  it('percentile interpolates linearly (numpy default)', () => {
    expect(percentile([1, 2, 3, 4], 50)).toBe(2.5);
    expect(percentile([10, 0, 5], 99)).toBeCloseTo(9.9, 12);
  });
});
