import { periodicHann, realSpectrum } from './fft';

/**
 * Short-time Fourier transform exactly as librosa's `stft(center=True, pad_mode='constant', window='hann')`:
 * the signal is zero-padded by nFft/2 on both sides, frame t starts at sample t·hop − nFft/2, there are
 * 1 + ⌊len/hop⌋ frames. Frames are streamed (a 5-minute take never holds its whole spectrogram).
 */
export interface StftOptions {
  readonly nFft: number;
  readonly hop: number;
  /** |X|² instead of |X|. */
  readonly power?: boolean;
}

export function frameCount(samples: number, hop: number): number {
  return 1 + Math.floor(samples / hop);
}

/** Calls `frame(t, spectrum)` for every frame; `spectrum` (nFft/2 + 1 values) is reused — copy what you keep. */
export function forEachFrame(
  x: Float32Array,
  { nFft, hop, power = false }: StftOptions,
  frame: (t: number, spectrum: Float64Array) => void,
  first = 0,
  last = frameCount(x.length, hop),
): void {
  const window = periodicHann(nFft);
  const buf = new Float64Array(nFft);
  const spec = new Float64Array(nFft / 2 + 1);
  const pad = nFft / 2;
  for (let t = first; t < last; t++) {
    const start = t * hop - pad;
    for (let i = 0; i < nFft; i++) {
      const s = start + i;
      buf[i] = s >= 0 && s < x.length ? x[s] * window[i] : 0;
    }
    realSpectrum(buf, nFft, spec, power);
    frame(t, spec);
  }
}

/** FFT bin range [lo, hi] (inclusive) whose centre frequencies k·sr/nFft lie within [fLo, fHi]. */
export function binRange(sampleRate: number, nFft: number, fLo: number, fHi: number): { lo: number; hi: number } {
  const df = sampleRate / nFft;
  return { lo: Math.ceil(fLo / df - 1e-9), hi: Math.min(nFft / 2, Math.floor(fHi / df + 1e-9)) };
}
