/**
 * One bandura string: Karplus-Strong at the string's measured Hz.
 *
 * Loop: delay line (N samples) → two-point average (0.5 sample, the string's high-frequency loss) → first-order
 * allpass (fractional delay d) → loop gain. N + 0.5 + d = sampleRate / hz exactly, so the pitch is exact
 * without resampling. A pluck refills the delay line with a shaped noise burst; damping lowers the loop gain,
 * so the string dies out over ~DAMP_T60 instead of stopping (no click).
 *
 * Runs inside the worklet: `createString` MUST stay self-contained (no outer identifiers, no imports). It is
 * stringified by worklet/source.ts. Allocation happens only here, at creation; pluck/damp/render allocate nothing.
 */
export interface StringVoice {
  /** (Re)start the string; a ringing string restarts. amp ≈ peak amplitude. */
  pluck(amp: number): void;
  /** Start dying out (finger on the string). */
  damp(): void;
  /** Add samples into out[from, to). */
  render(out: Float32Array, from: number, to: number): void;
  isActive(): boolean;
}

export function createString(sampleRate: number, hz: number, seed: number): StringVoice {
  const DAMP_T60 = 0.15; // s, after tOff / pause / loop wrap
  const SILENT = 1e-5;

  const period = sampleRate / hz;
  const n = Math.max(2, Math.floor(period - 0.6)); // keeps d in [0.1, 1.1): a well-behaved allpass
  const d = period - 0.5 - n;
  const c = (1 - d) / (1 + d);
  const buf = new Float32Array(n);
  const exc = new Float32Array(n);

  // Bass strings ring long, trebles shorter (seconds to -60 dB at the fundamental).
  const ringT60 = Math.min(9, Math.max(1.5, 4 * Math.pow(244 / hz, 0.45)));
  // The two-point average already loses |cos(π f0 / fs)| per period; the loop gain makes up the rest.
  const averageLoss = Math.cos((Math.PI * hz) / sampleRate);
  const loopGain = (t60: number) => Math.min(0.99999, Math.pow(10, -3 / (t60 * hz)) / averageLoss);
  const ringGain = loopGain(ringT60);
  const dampGain = loopGain(DAMP_T60);
  // Brighter pluck for higher strings; pluck point ~1/8 of the string (comb notch shapes the timbre).
  const brightness = Math.min(0.9, 0.35 + hz / 1600);
  const pluckAt = Math.max(1, Math.round(n * 0.13));

  let rng = (seed * 2654435761 + 1) >>> 0 || 1;
  let idx = 0;
  let prev = 0;
  let apIn = 0;
  let apOut = 0;
  let gain = ringGain;
  let active = false;

  return {
    pluck(amp) {
      let lp = 0;
      let mean = 0;
      for (let i = 0; i < n; i++) {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        lp += brightness * (rng / 2147483648 - 1 - lp);
        exc[i] = lp;
      }
      let peak = 0;
      for (let i = 0; i < n; i++) {
        const v = exc[i] - exc[(i + n - pluckAt) % n];
        buf[i] = v;
        mean += v;
      }
      mean /= n;
      for (let i = 0; i < n; i++) {
        buf[i] -= mean;
        peak = Math.max(peak, Math.abs(buf[i]));
      }
      const scale = peak > 0 ? amp / peak : 0;
      for (let i = 0; i < n; i++) buf[i] *= scale;
      idx = 0;
      prev = 0;
      apIn = 0;
      apOut = 0;
      gain = ringGain;
      active = true;
    },
    damp() {
      gain = dampGain;
    },
    render(out, from, to) {
      if (!active) return;
      let peak = 0;
      for (let i = from; i < to; i++) {
        const x = buf[idx];
        const avg = 0.5 * (x + prev);
        prev = x;
        const ap = c * avg + apIn - c * apOut;
        apIn = avg;
        apOut = ap;
        const y = gain * ap;
        buf[idx] = y;
        if (++idx === n) idx = 0;
        out[i] += y;
        const a = y < 0 ? -y : y;
        if (a > peak) peak = a;
      }
      if (peak < SILENT && to > from) {
        for (let i = 0; i < n; i++) if (Math.abs(buf[i]) >= SILENT) return;
        active = false;
      }
    },
    isActive: () => active,
  };
}
