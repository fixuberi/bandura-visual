import { periodicHann, realSpectrum } from '../../recognition/recording/signal/fft';

/**
 * Was there a new pluck? (T10, critic #4) Live spectral flux, one value per hop:
 *   frame     the newest N samples (N = 2048 at ≤ 64 kHz), periodic Hann, power spectrum, scaled so a full-scale sine ≈ 0 dB
 *   bands     1/6-octave bands 50 Hz … 8 kHz (each ≥ 1 bin), dB, floored at FLOOR_DB
 *   flux      mean over bands of max(0, dB now − dB one hop ago): a new string adds energy where the ringing one has
 *             none, so it rises even when the total level does not (a softer pluck over a louder ringing string)
 *   onset     flux ≥ max(MIN_FLUX, RATIO × the median of the last MEDIAN_HOPS fluxes) and the frame RMS ≥ the tuner's
 *             RMS gate; not within REFRACTORY_SECONDS of the previous onset (one pluck spans two overlapping frames)
 * A decaying string only loses energy, so its flux stays near 0; the room noise under the floor does not count.
 */
export const ONSET = {
  /** dB under full scale where a band stops counting (room noise of strings-1-21.wav ≈ −57 dBFS RMS spread over bands). */
  FLOOR_DB: -75,
  MIN_FLUX: 2.5,
  RATIO: 4,
  MEDIAN_HOPS: 8,
  REFRACTORY_SECONDS: 0.06,
  /** −60 dBFS, = the estimator's RMS gate. */
  MIN_RMS: 1e-3,
} as const;

const F_LO = 50;
const F_HI = 8000;
const BANDS_PER_OCTAVE = 6;

interface Band {
  readonly lo: number;
  readonly hi: number;
}

function bands(sampleRate: number, n: number): Band[] {
  const df = sampleRate / n;
  const out: Band[] = [];
  const count = Math.ceil(BANDS_PER_OCTAVE * Math.log2(F_HI / F_LO));
  let prevHi = 0;
  for (let b = 0; b < count; b++) {
    const fHi = F_LO * 2 ** ((b + 1) / BANDS_PER_OCTAVE);
    const hi = Math.min(n / 2, Math.floor(fHi / df));
    if (hi <= prevHi) continue; // narrower than a bin: merged into the next band
    out.push({ lo: Math.max(1, prevHi + 1), hi });
    prevHi = hi;
  }
  return out;
}

export class OnsetDetector {
  readonly frameSize: number;
  private readonly window: Float64Array;
  private readonly spec: Float64Array;
  private readonly frame: Float64Array;
  private readonly bands: Band[];
  private readonly scale: number;
  private readonly refractoryHops: number;
  private prev: Float64Array | null = null;
  private cur: Float64Array;
  private readonly recent: number[] = [];
  private sinceOnset = Infinity;
  /** The last hop's flux (for specs and logs). */
  flux = 0;

  constructor(sampleRate: number, hopSize: number) {
    this.frameSize = sampleRate > 64000 ? 4096 : 2048;
    const n = this.frameSize;
    this.window = periodicHann(n);
    this.spec = new Float64Array(n / 2 + 1);
    this.frame = new Float64Array(n);
    this.bands = bands(sampleRate, n);
    this.cur = new Float64Array(this.bands.length);
    // A full-scale sine under a Hann window peaks at n/4 in magnitude → (n/4)² in power.
    this.scale = 1 / (n / 4) ** 2;
    this.refractoryHops = Math.max(1, Math.round((ONSET.REFRACTORY_SECONDS * sampleRate) / hopSize));
  }

  /** One hop: the newest `frameSize` samples. True = a new pluck starts in this hop. */
  push(x: Float32Array): boolean {
    const n = this.frameSize;
    let energy = 0;
    for (let i = 0; i < n; i++) {
      const v = x[i];
      energy += v * v;
      this.frame[i] = v * this.window[i];
    }
    realSpectrum(this.frame, n, this.spec, true);
    const db = this.cur;
    for (let b = 0; b < this.bands.length; b++) {
      const { lo, hi } = this.bands[b];
      let p = 0;
      for (let k = lo; k <= hi; k++) p += this.spec[k];
      db[b] = Math.max(ONSET.FLOOR_DB, 10 * Math.log10(p * this.scale + 1e-30));
    }
    let flux = 0;
    if (this.prev) {
      for (let b = 0; b < db.length; b++) flux += Math.max(0, db[b] - this.prev[b]);
      flux /= db.length;
    }
    const prev = this.prev ?? new Float64Array(db.length);
    this.prev = db;
    this.cur = prev;
    this.flux = flux;

    const median = medianOf(this.recent);
    this.recent.push(flux);
    if (this.recent.length > ONSET.MEDIAN_HOPS) this.recent.shift();
    this.sinceOnset++;
    const rms = Math.sqrt(energy / n);
    if (this.sinceOnset >= this.refractoryHops && rms >= ONSET.MIN_RMS && flux >= Math.max(ONSET.MIN_FLUX, ONSET.RATIO * median)) {
      this.sinceOnset = 0;
      return true;
    }
    return false;
  }

  reset(): void {
    this.prev = null;
    this.recent.length = 0;
    this.sinceOnset = Infinity;
    this.flux = 0;
  }
}

function medianOf(a: readonly number[]): number {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : 0.5 * (s[m - 1] + s[m]);
}
