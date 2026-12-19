import type { TunerTarget } from '../../instrument';
import { periodicHann, realSpectrum } from '../../recognition/recording/signal/fft';

/**
 * Which string was just plucked while another one still rings? (T10, critic #4) The full-range NSDF of two strings at
 * once has no clear period (s9 + s11 a major third apart: clarity under the gate) or names the louder, older one.
 * What is new is what ROSE since the onset:
 *   spectra   N = 4096 (8192 above 64 kHz), Hann, dB; `before` = the frame that ends one hop before the onset hop
 *   rise(f)   max over the bins within ±RISE_CENTS of f (at least ±1 bin) of max(0, dB now − dB before)
 *   score(t)  mean rise at the target's partials k·f (k ≤ PARTIALS, below MAX_HZ) − mean rise at (k − ½)·f: the octave
 *             above (whose partials are every other one of the new string's) and the sub-octave both lose
 *   best      the highest score ≥ MIN_SCORE dB, else null
 */
export const NEW_STRING = {
  PARTIALS: 8,
  MAX_HZ: 5000,
  RISE_CENTS: 35,
  MIN_SCORE: 8,
  /** dB under a full-scale sine's bin: the room noise (≈ −85 dB per bin) rising does not count. */
  FLOOR_DB: -70,
} as const;

export class NewString {
  readonly frameSize: number;
  private readonly window: Float64Array;
  private readonly frame: Float64Array;
  private readonly spec: Float64Array;
  private before: Float64Array;
  private previous: Float64Array;
  private hadBefore = false;
  private readonly now: Float64Array;
  private hasBefore = false;

  constructor(private readonly sampleRate: number) {
    this.frameSize = sampleRate > 64000 ? 8192 : 4096;
    const n = this.frameSize;
    this.window = periodicHann(n);
    this.frame = new Float64Array(n);
    this.spec = new Float64Array(n / 2 + 1);
    this.before = new Float64Array(n / 2 + 1);
    this.previous = new Float64Array(n / 2 + 1);
    this.now = new Float64Array(n / 2 + 1);
  }

  /** The spectrum before the onset (`x` = frameSize samples). */
  start(x: Float32Array): void {
    [this.previous, this.before] = [this.before, this.previous];
    this.hadBefore = this.hasBefore;
    this.db(x, this.before);
    this.hasBefore = true;
  }

  /** Back to the spectrum before the previous `start` (that onset was not a new string). */
  restore(): void {
    [this.previous, this.before] = [this.before, this.previous];
    this.hasBefore = this.hadBefore;
  }

  clear(): void {
    this.hasBefore = false;
  }

  get active(): boolean {
    return this.hasBefore;
  }

  /** The target whose partials rose most since `start`, or null. */
  best(x: Float32Array, targets: readonly TunerTarget[]): { order: number; score: number } | null {
    if (!this.hasBefore) return null;
    this.db(x, this.now);
    let best: { order: number; score: number } | null = null;
    for (const t of targets) {
      const score = this.scoreOf(t.targetHz);
      if (score >= NEW_STRING.MIN_SCORE && (!best || score > best.score)) best = { order: t.order, score };
    }
    return best;
  }

  /** Has the string at `hz` risen since `start` (score ≥ MIN_SCORE)? */
  risen(x: Float32Array, hz: number): boolean {
    if (!this.hasBefore) return false;
    this.db(x, this.now);
    return this.scoreOf(hz) >= NEW_STRING.MIN_SCORE;
  }

  private scoreOf(hz: number): number {
    let on = 0;
    let off = 0;
    let n = 0;
    for (let k = 1; k <= NEW_STRING.PARTIALS && k * hz < NEW_STRING.MAX_HZ; k++) {
      on += this.rise(k * hz);
      off += this.rise((k - 0.5) * hz);
      n++;
    }
    return n === 0 ? -Infinity : (on - off) / n;
  }

  private rise(hz: number): number {
    const df = this.sampleRate / this.frameSize;
    const k = 2 ** (NEW_STRING.RISE_CENTS / 1200);
    const c = hz / df;
    const lo = Math.max(1, Math.min(Math.floor(hz / k / df), Math.round(c) - 1));
    const hi = Math.min(this.now.length - 1, Math.max(Math.ceil((hz * k) / df), Math.round(c) + 1));
    let r = 0;
    for (let i = lo; i <= hi; i++) r = Math.max(r, this.now[i] - this.before[i]);
    return r;
  }

  private db(x: Float32Array, out: Float64Array): void {
    const n = this.frameSize;
    for (let i = 0; i < n; i++) this.frame[i] = x[i] * this.window[i];
    realSpectrum(this.frame, n, this.spec, true);
    const scale = 1 / (n / 4) ** 2;
    for (let i = 0; i < out.length; i++) out[i] = Math.max(NEW_STRING.FLOOR_DB, 10 * Math.log10(this.spec[i] * scale + 1e-30));
  }
}
