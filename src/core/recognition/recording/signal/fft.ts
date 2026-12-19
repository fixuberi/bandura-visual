/**
 * Radix-2 FFT for real signals. `realSpectrum(frame, n, out)` = |rfft(frame zero-padded to n)|, i.e. numpy's
 * `np.abs(np.fft.rfft(x, n))` — n/2 + 1 magnitudes, unscaled. A real frame of n samples is packed into a complex one
 * of n/2 (even samples = re, odd = im), transformed, and split back; twiddles are cached per size.
 * `autocorrelate(frame, n, out)` = signed autocorrelation by the same FFT twice (Wiener–Khinchin), for core/tuner.
 */

interface Plan {
  readonly half: number;
  /** Bit-reversal permutation of 0..half-1. */
  readonly rev: Uint32Array;
  /** cos/sin of −2πk/half, k < half/2: the complex FFT of size half. */
  readonly cos: Float64Array;
  readonly sin: Float64Array;
  /** cos/sin of −2πk/n, k ≤ half/2: the split step. */
  readonly splitCos: Float64Array;
  readonly splitSin: Float64Array;
  readonly re: Float64Array;
  readonly im: Float64Array;
}

const plans = new Map<number, Plan>();

function plan(n: number): Plan {
  let p = plans.get(n);
  if (p) return p;
  if (n < 4 || (n & (n - 1)) !== 0) throw new Error(`FFT: size must be a power of two ≥ 4, got ${n}`);
  const half = n >> 1;
  const bits = Math.log2(half);
  const rev = new Uint32Array(half);
  for (let i = 0; i < half; i++) {
    let r = 0;
    for (let b = 0, v = i; b < bits; b++, v >>= 1) r = (r << 1) | (v & 1);
    rev[i] = r;
  }
  const cos = new Float64Array(half >> 1);
  const sin = new Float64Array(half >> 1);
  for (let k = 0; k < half >> 1; k++) {
    cos[k] = Math.cos((-2 * Math.PI * k) / half);
    sin[k] = Math.sin((-2 * Math.PI * k) / half);
  }
  const splitCos = new Float64Array((half >> 1) + 1);
  const splitSin = new Float64Array((half >> 1) + 1);
  for (let k = 0; k <= half >> 1; k++) {
    splitCos[k] = Math.cos((-2 * Math.PI * k) / n);
    splitSin[k] = Math.sin((-2 * Math.PI * k) / n);
  }
  p = { half, rev, cos, sin, splitCos, splitSin, re: new Float64Array(half), im: new Float64Array(half) };
  plans.set(n, p);
  return p;
}

/** In place, size = re.length (power of two), forward (e^{−i…}). */
function complexFft(p: Plan): void {
  const { half: m, rev, cos, sin, re, im } = p;
  for (let i = 0; i < m; i++) {
    const j = rev[i];
    if (j > i) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  for (let size = 2; size <= m; size <<= 1) {
    const halfSize = size >> 1;
    const step = m / size;
    for (let start = 0; start < m; start += size) {
      for (let k = 0, w = 0; k < halfSize; k++, w += step) {
        const a = start + k;
        const b = a + halfSize;
        const wr = cos[w];
        const wi = sin[w];
        const xr = re[b] * wr - im[b] * wi;
        const xi = re[b] * wi + im[b] * wr;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/** Real FFT of `frame` zero-padded / truncated to n: calls `put(k, re, im)` with X[k] for k = 0..n/2. */
function realFft(frame: ArrayLike<number>, n: number, put: (k: number, xr: number, xi: number) => void): void {
  const p = plan(n);
  const { half, re, im, splitCos, splitSin } = p;
  const len = Math.min(frame.length, n);
  for (let i = 0; i < half; i++) {
    const a = 2 * i;
    re[i] = a < len ? frame[a] : 0;
    im[i] = a + 1 < len ? frame[a + 1] : 0;
  }
  complexFft(p);
  // X[k] = E[k] + e^{−2πik/n} O[k], E/O from Z[k] and conj(Z[half − k]).
  put(0, re[0] + im[0], 0);
  put(half, re[0] - im[0], 0);
  for (let k = 1; k <= half >> 1; k++) {
    const zr = re[k];
    const zi = im[k];
    const cr = re[half - k];
    const ci = -im[half - k];
    const er = 0.5 * (zr + cr);
    const ei = 0.5 * (zi + ci);
    // O = (Z − conj Z') / 2i
    const or = 0.5 * (zi - ci);
    const oi = -0.5 * (zr - cr);
    const wr = splitCos[k];
    const wi = splitSin[k];
    const tr = wr * or - wi * oi;
    const ti = wr * oi + wi * or;
    put(k, er + tr, ei + ti);
    // X[half − k] = conj(E[k]) − conj(w_k · O[k])  (w_{half−k} = −conj(w_k))
    if (k !== half - k) put(half - k, er - tr, -(ei - ti));
  }
}

/**
 * Magnitudes of the real FFT of `frame` (zero-padded or truncated to n): out[k] = |X[k]|, k = 0..n/2.
 * `out` must hold n/2 + 1 values; `power` = true writes |X[k]|² instead.
 */
export function realSpectrum(frame: ArrayLike<number>, n: number, out: Float64Array | Float32Array, power = false): void {
  realFft(frame, n, (k, xr, xi) => {
    const m2 = xr * xr + xi * xi;
    out[k] = power ? m2 : Math.sqrt(m2);
  });
}

const evenPower = new Map<number, Float64Array>();

/**
 * Signed autocorrelation of `frame` zero-padded to n (power of two): out[τ] = Σ_j x[j]·x[(j + τ) mod n] for
 * τ = 0..out.length − 1 (out.length ≤ n/2 + 1). With n ≥ 2 · frame.length it is the linear one, Σ_{j < len − τ} x[j]·x[j + τ]
 * (Wiener–Khinchin): |X|² by one real FFT, then a second forward FFT of that real, even sequence — its real part / n.
 * Used by core/tuner (MPM, BV-16 T20).
 */
export function autocorrelate(frame: ArrayLike<number>, n: number, out: Float64Array | Float32Array): void {
  if (out.length > (n >> 1) + 1) throw new Error(`autocorrelate: out holds ${out.length} lags, at most n/2 + 1 = ${(n >> 1) + 1}`);
  let p = evenPower.get(n);
  if (!p) evenPower.set(n, (p = new Float64Array(n)));
  const pw = p;
  realFft(frame, n, (k, xr, xi) => {
    const m2 = xr * xr + xi * xi;
    pw[k] = m2;
    if (k > 0 && k < n >> 1) pw[n - k] = m2;
  });
  const lags = out.length;
  realFft(pw, n, (k, xr) => {
    if (k < lags) out[k] = xr / n;
  });
}

/** Periodic Hann (scipy `get_window('hann', n)`, librosa's STFT window): 0.5 − 0.5·cos(2πi/n). */
export function periodicHann(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/** Symmetric Hann (numpy `np.hanning(n)`): 0.5 − 0.5·cos(2πi/(n − 1)). */
export function symmetricHann(n: number): Float64Array {
  const w = new Float64Array(n);
  if (n === 1) w[0] = 1;
  for (let i = 0; n > 1 && i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
  return w;
}
