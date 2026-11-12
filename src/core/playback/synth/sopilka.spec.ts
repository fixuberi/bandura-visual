import { createSopilka } from './sopilka';

const SR = 48000;
const AMP = 0.13;

/** Plays one note from 0 for `holdS` seconds, renders `totalS` seconds in 128-frame blocks. */
function render(hz: number, holdS: number, totalS: number, sampleRate = SR): Float32Array {
  const s = createSopilka(sampleRate);
  const out = new Float32Array(Math.round(sampleRate * totalS));
  const off = Math.round(sampleRate * holdS);
  s.noteOn(0, hz, AMP);
  for (let i = 0; i < out.length; i += 128) {
    const to = Math.min(out.length, i + 128);
    if (off >= i && off < to) {
      s.render(out, i, off);
      s.noteOff(0);
      s.render(out, off, to);
    } else s.render(out, i, to);
  }
  return out;
}

/** Fundamental by normalised autocorrelation around the expected period, parabolic peak interpolation. */
function estimatePitch(x: Float32Array, sampleRate: number, expectedHz: number): number {
  const corr = (lag: number) => {
    let s = 0;
    let e0 = 0;
    let e1 = 0;
    for (let i = 0; i + lag < x.length; i++) {
      s += x[i] * x[i + lag];
      e0 += x[i] * x[i];
      e1 += x[i + lag] * x[i + lag];
    }
    return s / Math.sqrt(e0 * e1);
  };
  const expected = sampleRate / expectedHz;
  let best = 0;
  let bestC = -Infinity;
  for (let lag = Math.floor(expected * 0.8); lag <= Math.ceil(expected * 1.2); lag++) {
    const c = corr(lag);
    if (c > bestC) [best, bestC] = [lag, c];
  }
  const [a, b, c] = [corr(best - 1), bestC, corr(best + 1)];
  const shift = (0.5 * (a - c)) / (a - 2 * b + c);
  return sampleRate / (best + shift);
}

const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);
const rms = (x: Float32Array, from: number, to: number) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return Math.sqrt(s / (to - from));
};
const at = (s: number) => Math.round(s * SR);
/** Largest sample-to-sample step in [from, to). */
const maxJump = (x: Float32Array, from: number, to: number) => {
  let m = 0;
  for (let i = Math.max(1, from); i < to; i++) m = Math.max(m, Math.abs(x[i] - x[i - 1]));
  return m;
};

describe('sopilka (voice part)', () => {
  it.each([
    [293.66, SR], // D4, the lowest note of the «Про Супруна» voice
    [440, SR],
    [659.26, 44100], // E5
    [1046.5, 44100],
  ])('%s Hz at %s Hz sample rate: within ±10 cents before and with vibrato', (hz, sr) => {
    const x = render(hz, 1.2, 1.2, sr);
    const straight = x.subarray(Math.round(0.06 * sr), Math.round(0.2 * sr));
    const vibrato = x.subarray(Math.round(0.5 * sr), Math.round(1.1 * sr));
    expect(Math.abs(cents(estimatePitch(straight, sr, hz), hz))).toBeLessThan(10);
    expect(Math.abs(cents(estimatePitch(vibrato, sr, hz), hz))).toBeLessThan(10);
  });

  it('attack ≈ 30–60 ms, holds for the note, release ≈ 60–100 ms (to −40 dB)', () => {
    const x = render(440, 1, 1.5);
    const sustain = rms(x, at(0.6), at(0.9));
    // 10 ms windows: when does the level reach 90 %?
    let reached = 0;
    for (let t = 0; t < 0.2; t += 0.005) {
      if (rms(x, at(t), at(t + 0.01)) >= 0.9 * sustain) {
        reached = t + 0.01;
        break;
      }
    }
    expect(reached).toBeGreaterThanOrEqual(0.03);
    expect(reached).toBeLessThanOrEqual(0.06);
    expect(rms(x, at(0.95), at(1))).toBeGreaterThan(0.85 * sustain); // still holding right before noteOff
    expect(rms(x, at(1.06), at(1.07))).toBeGreaterThan(0.01 * sustain); // not cut
    expect(rms(x, at(1.1), at(1.11))).toBeLessThan(0.01 * sustain); // ≤ 100 ms
    expect(rms(x, at(1.3), at(1.5))).toBe(0); // the voice went idle
  });

  it('no clicks: on/off steps are no larger than in the steady tone', () => {
    const x = render(587.33, 0.5, 0.8);
    const steady = maxJump(x, at(0.25), at(0.45));
    expect(Math.abs(x[0])).toBeLessThan(0.002);
    expect(maxJump(x, 0, at(0.001))).toBeLessThan(steady * 0.1); // starts from silence
    expect(maxJump(x, 0, at(0.05))).toBeLessThanOrEqual(steady * 1.5); // the attack's extra breath, no step
    expect(maxJump(x, at(0.5), at(0.52))).toBeLessThanOrEqual(steady * 1.05);
  });

  it('breath: the attack is noisier than the sustain', () => {
    // Noise shows as the part of the signal that does not repeat one period later.
    const hz = 375; // 128 samples per period at 48 kHz
    const x = render(hz, 1, 1);
    const aperiodic = (from: number, to: number) => {
      let d = 0;
      let e = 0;
      for (let i = from; i < to; i++) {
        d += (x[i] - x[i - 128]) ** 2;
        e += x[i] ** 2;
      }
      return Math.sqrt(d / e);
    };
    const attack = aperiodic(at(0.03), at(0.06));
    const sustain = aperiodic(at(0.13), at(0.19)); // before vibrato
    expect(attack).toBeGreaterThan(sustain * 1.5);
    expect(sustain).toBeGreaterThan(0.005); // some breath stays
  });

  it('overlapping notes both sound; noteOff releases only its own note', () => {
    const s = createSopilka(SR);
    const out = new Float32Array(SR);
    s.noteOn(1, 440, AMP);
    s.noteOn(2, 660, AMP);
    s.render(out, 0, at(0.3));
    const both = rms(out, at(0.2), at(0.3));
    s.noteOff(1);
    s.render(out, at(0.3), SR);
    const one = rms(out, at(0.6), at(0.7));
    expect(both).toBeGreaterThan(one * 1.3);
    expect(Math.abs(cents(estimatePitch(out.subarray(at(0.6), at(0.9)), SR, 660), 660))).toBeLessThan(10);
  });

  it('releaseAll(fast) fades within ~20 ms without a step', () => {
    const s = createSopilka(SR);
    const out = new Float32Array(SR);
    s.noteOn(0, 440, AMP);
    s.render(out, 0, at(0.5));
    const steady = maxJump(out, at(0.3), at(0.5));
    s.releaseAll(true);
    s.render(out, at(0.5), SR);
    expect(maxJump(out, at(0.5), at(0.52))).toBeLessThanOrEqual(steady * 1.05);
    expect(rms(out, at(0.53), at(0.54))).toBeLessThan(rms(out, at(0.4), at(0.5)) * 0.01);
    expect(s.isActive()).toBe(false);
  });

  it('a seventh note steals a voice without a restart (phase and level continue)', () => {
    const s = createSopilka(SR);
    const out = new Float32Array(at(0.6));
    for (let k = 0; k < 6; k++) s.noteOn(k, 440, AMP);
    s.render(out, 0, at(0.4));
    const steady = maxJump(out, at(0.3), at(0.4));
    s.noteOn(6, 440, AMP);
    s.render(out, at(0.4), at(0.6));
    expect(maxJump(out, at(0.4), at(0.41))).toBeLessThanOrEqual(steady * 1.2);
  });
});
