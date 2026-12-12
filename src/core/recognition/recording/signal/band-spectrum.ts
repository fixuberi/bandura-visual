import { binRange, forEachFrame, frameCount } from './stft';

/**
 * The spectrogram method B works on (spike `method_templates.spectrogram`): |STFT 4096, Hann, centred|, hop 256
 * (5.3 ms at 48 kHz), only the bins between 50 Hz and 4 kHz (337 bins at 48 kHz). Both the calibration templates and
 * the per-frame decomposition use it.
 */
export const N_FFT = 4096;
export const HOP = 256;
export const F_LO = 50;
export const F_HI = 4000;

export interface Band {
  readonly lo: number;
  readonly hi: number;
  readonly bins: number;
  /** Seconds per frame. */
  readonly dt: number;
  readonly frames: number;
}

export function band(samples: number, sampleRate: number): Band {
  const { lo, hi } = binRange(sampleRate, N_FFT, F_LO, F_HI);
  return { lo, hi, bins: hi - lo + 1, dt: HOP / sampleRate, frames: frameCount(samples, HOP) };
}

/** `frame(t, magnitudes)` for frames first..last−1; `magnitudes` (b.bins values) is a view that is reused. */
export function forEachBandFrame(
  x: Float32Array,
  b: Band,
  frame: (t: number, magnitudes: Float64Array) => void,
  first = 0,
  last = b.frames,
): void {
  forEachFrame(x, { nFft: N_FFT, hop: HOP }, (t, spec) => frame(t, spec.subarray(b.lo, b.hi + 1)), Math.max(0, first), Math.min(b.frames, last));
}
