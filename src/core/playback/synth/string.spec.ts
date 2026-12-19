import { createInstrument, MY_BANDURA } from '../../instrument';
import { createClick } from './click';
import { createString } from './string';

const myBandura = createInstrument(MY_BANDURA);

const SR = 48000;

function render(hz: number, seconds: number, sampleRate = SR): Float32Array {
  const v = createString(sampleRate, hz, 7);
  const out = new Float32Array(Math.round(sampleRate * seconds));
  v.pluck(0.5);
  for (let i = 0; i < out.length; i += 128) v.render(out, i, Math.min(out.length, i + 128));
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

describe('Karplus-Strong string', () => {
  it('string 7 (its reference, ≈ 244.6 Hz) sounds within ±10 cents over 1 s', () => {
    const s7 = myBandura.strings[6];
    expect(s7.hz).toBe(MY_BANDURA.strings[6].referenceHz);
    const pitch = estimatePitch(render(s7.hz, 1), SR, s7.hz);
    expect(Math.abs(cents(pitch, s7.hz))).toBeLessThan(10);
  });

  it.each([
    [59.5, 44100],
    [490.5, 48000],
    [980, 44100],
  ])('%s Hz at %s Hz sample rate is within ±10 cents', (hz, sr) => {
    expect(Math.abs(cents(estimatePitch(render(hz, 1, sr), sr, hz), hz))).toBeLessThan(10);
  });

  it('rings for a long time but dies out within ~0.3 s once damped', () => {
    const v = createString(SR, 244, 1);
    const out = new Float32Array(SR * 2);
    v.pluck(0.5);
    v.render(out, 0, SR);
    const ringing = rms(out, SR - 4800, SR);
    expect(ringing).toBeGreaterThan(0.005);
    v.damp();
    v.render(out, SR, 2 * SR);
    expect(rms(out, SR + 14400, SR + 19200)).toBeLessThan(ringing * 0.01); // 0.3–0.4 s after damping
    // Gradual: the first 10 ms after damping still carry most of the level (no hard cut).
    expect(rms(out, SR, SR + 480)).toBeGreaterThan(ringing * 0.5);
  });

  it('goes inactive when silent and a re-pluck restarts it', () => {
    const v = createString(SR, 980, 3);
    const out = new Float32Array(SR);
    v.pluck(0.5);
    v.damp();
    for (let i = 0; i < SR; i += 128) v.render(out, i, i + 128);
    expect(v.isActive()).toBe(false);
    v.pluck(0.5);
    expect(v.isActive()).toBe(true);
    const again = new Float32Array(4800);
    v.render(again, 0, 4800);
    expect(rms(again, 0, 4800)).toBeGreaterThan(0.05);
  });

  it('metronome click is short', () => {
    const c = createClick(SR);
    const out = new Float32Array(4800);
    c.trigger();
    c.render(out, 0, 4800);
    expect(rms(out, 0, 480)).toBeGreaterThan(0.05);
    expect(rms(out, 2400, 4800)).toBe(0);
  });
});
