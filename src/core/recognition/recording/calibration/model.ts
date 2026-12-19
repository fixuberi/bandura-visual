/**
 * What a calibration IS: per string, the measured Hz and its spectrum template, measured from one take of
 * «strings 1 → 21» (`calibrateStrings`) or from one take per string (the wizard, `calibrationFromStrings`). Plain
 * JSON-safe data (stored in the library, sent to a worker), versioned; both ways give the same format.
 *
 * Templates live on a Hz grid (`hzStart + i·hzStep`, the FFT bins of the calibration take), not on FFT bins, so a
 * recording at another sample rate gets its templates by interpolation (`templateMatrix`).
 *
 * The active calibration of a bandura also sets what it sounds at: `createInstrument(def, calibration)` takes each
 * string's measured `hz` as the sounding Hz (D32, N9). It is measured against the string's `referenceHz`, stored as
 * `presetHz` (critic #1).
 */
export const CALIBRATION_VERSION = 1;

export interface CalibratedString {
  readonly stringId: string;
  /** 1-based, bass → treble (= the order plucked in the take). */
  readonly order: number;
  /** The string's `referenceHz` when calibrated (name kept: stored JSON). */
  readonly presetHz: number;
  /** Measured fundamental. */
  readonly hz: number;
  /** 1200·log2(hz / presetHz). */
  readonly cents: number;
  /** Seconds into the take the string was measured from: the one 1 → 21 take, or that string's own wizard take (X8). */
  readonly onset: number;
  /** Mean magnitude spectrum 50–400 ms after the pluck, L2-normalised, on `RecordingCalibration.grid`. */
  readonly template: readonly number[];
}

export interface RecordingCalibration {
  readonly version: typeof CALIBRATION_VERSION;
  readonly instrumentId: string;
  /** Of the calibration take. */
  readonly sampleRate: number;
  readonly grid: { readonly hzStart: number; readonly hzStep: number };
  /** In string order. */
  readonly strings: readonly CalibratedString[];
}

/** Throws (Ukrainian) unless `v` is a calibration this code can use. */
export function checkCalibration(v: unknown): RecordingCalibration {
  const c = v as RecordingCalibration;
  if (!c || typeof c !== 'object') throw new Error('калібрування: порожні дані');
  if (c.version !== CALIBRATION_VERSION) throw new Error(`калібрування: невідома версія ${String(c.version)}`);
  if (!Array.isArray(c.strings) || !c.strings.length) throw new Error('калібрування: немає струн');
  const size = c.strings[0].template?.length ?? 0;
  if (!(c.grid?.hzStep > 0) || !size || c.strings.some((s) => s.template?.length !== size || !(s.hz > 0))) {
    throw new Error('калібрування: пошкоджені шаблони');
  }
  return c;
}

/**
 * Templates for a recording at `sampleRate` analysed with `nFft`: one row per calibrated string (linear interpolation
 * from the calibration grid onto the bins lo..hi, re-normalised) plus a flat row that soaks up pluck noise.
 * Row-major Float64Array [rows × bins].
 */
export function templateMatrix(
  cal: RecordingCalibration,
  sampleRate: number,
  nFft: number,
  lo: number,
  hi: number,
): { matrix: Float64Array; rows: number; bins: number } {
  const bins = hi - lo + 1;
  const rows = cal.strings.length + 1;
  const matrix = new Float64Array(rows * bins);
  const { hzStart, hzStep } = cal.grid;
  cal.strings.forEach((s, r) => {
    let norm = 0;
    for (let b = 0; b < bins; b++) {
      const v = templateValue(s.template, (((lo + b) * sampleRate) / nFft - hzStart) / hzStep);
      matrix[r * bins + b] = v;
      norm += v * v;
    }
    norm = Math.sqrt(norm) || 1;
    for (let b = 0; b < bins; b++) matrix[r * bins + b] /= norm;
  });
  const flat = 1 / Math.sqrt(bins);
  for (let b = 0; b < bins; b++) matrix[(rows - 1) * bins + b] = flat;
  return { matrix, rows, bins };
}

/** A template's value at fractional index `pos` of its grid: linear between neighbours, 0 outside (templateMatrix, X12). */
export function templateValue(t: readonly number[], pos: number): number {
  const i = Math.floor(pos + 1e-9);
  const frac = Math.max(0, pos - i);
  if (i < 0 || i >= t.length) return 0;
  return frac < 1e-9 || i + 1 >= t.length ? t[i] : t[i] + (t[i + 1] - t[i]) * frac;
}
