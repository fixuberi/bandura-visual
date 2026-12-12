import { forEachFrame, frameCount } from './stft';

/**
 * Spectral flux = librosa `onset.onset_strength(y, sr, hop_length)` with its defaults, which the spike used for both
 * the calibration plucks and the attack times of method B:
 *   |STFT 2048, Hann, centred|² → 128 Slaney mel bands (0 … sr/2, area-normalised) → dB (10·log10, floor 1e-10,
 *   clamped to 80 dB below the loudest value of the whole take) → per band max(0, frame t+1 − frame t) → mean of bands,
 *   shifted right by 1 + 2048 / (2·hop) frames (librosa's "centre" compensation) with zeros in front.
 * Memory: the mel dB matrix of the take (128 × frames, Float32) is kept for the global 80 dB clamp — ≈ 12 MB per
 * minute at hop 128 / 48 kHz.
 */
const N_FFT = 2048;
const N_MELS = 128;
const TOP_DB = 80;
const AMIN = 1e-10;

export function onsetStrength(x: Float32Array, sampleRate: number, hop: number): Float32Array {
  const frames = frameCount(x.length, hop);
  const bank = melBank(sampleRate, N_FFT, N_MELS);
  const db = new Float32Array(frames * N_MELS);
  let top = -Infinity;
  forEachFrame(x, { nFft: N_FFT, hop, power: true }, (t, power) => {
    const row = t * N_MELS;
    for (let m = 0; m < N_MELS; m++) {
      const { lo, weights } = bank[m];
      let s = 0;
      for (let i = 0; i < weights.length; i++) s += weights[i] * power[lo + i];
      const v = 10 * Math.log10(Math.max(AMIN, s));
      db[row + m] = v;
      if (v > top) top = v;
    }
  });
  const floor = top - TOP_DB;
  for (let i = 0; i < db.length; i++) if (db[i] < floor) db[i] = floor;

  const env = new Float32Array(frames);
  const shift = 1 + Math.floor(N_FFT / (2 * hop));
  for (let t = shift; t < frames; t++) {
    const a = (t - shift) * N_MELS; // raw difference index t − shift: frame (t − shift + 1) − frame (t − shift)
    const b = a + N_MELS;
    if (b + N_MELS > db.length) break;
    let s = 0;
    for (let m = 0; m < N_MELS; m++) {
      const d = db[b + m] - db[a + m];
      if (d > 0) s += d;
    }
    env[t] = s / N_MELS;
  }
  return env;
}

interface MelFilter {
  /** First FFT bin with a non-zero weight. */
  readonly lo: number;
  readonly weights: Float64Array;
}

/** librosa `filters.mel(sr, n_fft, n_mels, fmin=0, fmax=sr/2, htk=False, norm='slaney')`, stored sparse. */
function melBank(sampleRate: number, nFft: number, nMels: number): MelFilter[] {
  const bins = nFft / 2 + 1;
  const fmax = sampleRate / 2;
  const lo = hzToMel(0);
  const hi = hzToMel(fmax);
  const melF = Array.from({ length: nMels + 2 }, (_, i) => melToHz(lo + ((hi - lo) * i) / (nMels + 1)));
  const filters: MelFilter[] = [];
  for (let m = 0; m < nMels; m++) {
    const enorm = 2 / (melF[m + 2] - melF[m]);
    const fdLo = melF[m + 1] - melF[m];
    const fdHi = melF[m + 2] - melF[m + 1];
    const w: number[] = [];
    let first = -1;
    for (let k = 0; k < bins; k++) {
      const f = (k * sampleRate) / nFft;
      const lower = (f - melF[m]) / fdLo;
      const upper = (melF[m + 2] - f) / fdHi;
      const v = Math.max(0, Math.min(lower, upper));
      if (v > 0) {
        if (first < 0) first = k;
        w[k - first] = v * enorm;
      } else if (first >= 0) break;
    }
    filters.push({ lo: Math.max(0, first), weights: Float64Array.from(w, (v) => v ?? 0) });
  }
  return filters;
}

// Slaney mel scale: linear below 1 kHz, logarithmic above.
const F_SP = 200 / 3;
const MIN_LOG_HZ = 1000;
const MIN_LOG_MEL = MIN_LOG_HZ / F_SP;
const LOG_STEP = Math.log(6.4) / 27;

function hzToMel(f: number): number {
  return f >= MIN_LOG_HZ ? MIN_LOG_MEL + Math.log(f / MIN_LOG_HZ) / LOG_STEP : f / F_SP;
}

function melToHz(m: number): number {
  return m >= MIN_LOG_MEL ? MIN_LOG_HZ * Math.exp(LOG_STEP * (m - MIN_LOG_MEL)) : F_SP * m;
}
