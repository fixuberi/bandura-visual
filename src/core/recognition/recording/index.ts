/**
 * core/recognition/recording — the user's own playing (a WAV / a take from core/recording) → which string was plucked
 * when → a Score in free time (F15, D11 method B of spike S3: spikes/recording-transcribe/method_templates.py).
 * Pure TS, no Web Audio: runs in a worker as well as in tests. Two steps, both here:
 *
 *   calibration — two ways to the same RecordingCalibration (calibration/model.ts: versioned JSON, templates on a Hz
 *   grid, any sample rate). Both measure a pluck with calibration/at-pluck.ts: `pitchAt` (FFT 2^20 of 0.2–1.5 s after
 *   it, harmonic search around a prior, measure-pitch.ts) and `templateAt` (mean |STFT| 50–400 ms after it).
 *
 *   calibrateStrings(pcm, sampleRate, instrument)      one take of strings 1 → 21, one pluck each, ≈ 3 s apart
 *     calibration/find-plucks.ts    the 21 strongest spectral-flux peaks ≥ 1.5 s apart = the plucks, in time order
 *     calibration/calibrate.ts      pitch ±150 cents of referenceHz, checks (rising, ±100 cents), template per string
 *     → CalibrationResult { strings (table for the user, each with `suggested`: the nearest written note of the take,
 *       display only), problems, calibration | null }
 *
 *   the bandura wizard: one take per string, the calibration built at save
 *     measureString(pcm, sampleRate, priorHz, searchCents = 600)   calibration/measure-string.ts
 *       → ok { onset, hz, template, grid, sampleRate } | no-pluck | two-plucks (pluck rules there, X2)
 *     calibrationFromStrings(def, measured[21])                     calibration/from-strings.ts
 *       presetHz / cents vs the final def's referenceHz, onset = seconds into that string's take (X4, X8); templates
 *       of another sample rate interpolated onto the first take's grid (X12)
 *     oneTakeStrings(pcm, sampleRate, calibrateStrings result)      the same file: a 1 → 21 take as per-string
 *       measurements (W9 «Заповнити з запису»), accepted rows only
 *
 *   transcribeRecording(pcm, sampleRate, calibration, {instrument, title, onProgress})
 *     calibration/model.ts     templateMatrix: 21 string templates on this take's bins + 1 flat (noise) row
 *     transcribe/activations.ts every STFT frame (4096 / hop 256) = NNLS mix of the templates → activation per string
 *     signal/onset-strength.ts  spectral flux (hop 128) → its peaks = attacks in the waveform (2.7 ms resolution)
 *     transcribe/onsets.ts     per string: jumps of its activation, filtered (rel / floor / ratio), snapped to an
 *                              attack ±40 ms (none → not a pluck)
 *     transcribe/to-score.ts   → Score { source 'recording', tempo 60 (quarter = second), one system, one part }
 *
 * signal/ holds the DSP the spike took from numpy / librosa / scipy, re-implemented to give the same numbers:
 * FFT (fft.ts), STFT (stft.ts), the 4096 / 50 Hz–4 kHz band (band-spectrum.ts), flux (onset-strength.ts),
 * find_peaks / percentile (peaks.ts). evaluate/ scores onsets against a hand-made truth (spike score.py) — tests only.
 *
 * Calibration measures against each string's `referenceHz`, never its sounding `hz` (critic #1), so the same take
 * gives the same result whether or not the instrument already plays a calibration. The wizard searches around a prior instead
 * (layout note or referenceHz) and stores cents vs the final referenceHz. The synth plays the active
 * bandura's calibration Hz: `createInstrument(def, calibration)` in core/instrument (D32, N9).
 * Extra notes (≈ 0.9 per correct one in the spike) are left to the editor.
 */
import type { Instrument } from '../../instrument';
import type { Score } from '../../score';
import { checkCalibration, templateMatrix, type RecordingCalibration } from './calibration/model';
import { band, N_FFT } from './signal/band-spectrum';
import { onsetStrength } from './signal/onset-strength';
import { findPeaks } from './signal/peaks';
import { activations } from './transcribe/activations';
import { detectOnsets, type OnsetParams } from './transcribe/onsets';
import { onsetsToScore } from './transcribe/to-score';

export { calibrateStrings, MAX_CENTS_FROM_PRESET, type CalibrationResult, type MeasuredString } from './calibration/calibrate';
export { pitchAt, templateAt, templateGrid } from './calibration/at-pluck';
export { measureString, PLUCK_FLUX_K, WIZARD_SEARCH_CENTS, type StringMeasurement, type StringTake } from './calibration/measure-string';
export { calibrationFromStrings, oneTakeStrings } from './calibration/from-strings';
export { SEARCH_CENTS } from './calibration/measure-pitch';
export type { SuggestedString } from '../../instrument';
export { CALIBRATION_VERSION, checkCalibration, type CalibratedString, type RecordingCalibration } from './calibration/model';
export { MAX_NOTE_SECONDS, RECORDING_TEMPO } from './transcribe/to-score';
export { ONSET_PARAMS, type OnsetParams } from './transcribe/onsets';

/** Spectral-flux peaks that count as attacks (spike `flux_peaks`: librosa onset_strength hop 128, find_peaks 0.3 / 3). */
const FLUX_HOP = 128;
const FLUX_HEIGHT = 0.3;
const FLUX_DISTANCE = 3;

export type TranscribePhase = 'spectrum' | 'attacks' | 'notes';

export interface TranscribeOptions {
  /** The bandura the calibration belongs to (its id must match). */
  readonly instrument: Instrument;
  readonly title?: string;
  readonly params?: Partial<OnsetParams>;
  /** fraction 0..1 of the whole job. */
  readonly onProgress?: (phase: TranscribePhase, fraction: number) => void;
}

export interface RecognizedOnset {
  readonly stringId: string;
  /** 1-based string order. */
  readonly string: number;
  readonly onset: number;
  readonly strength: number;
}

export interface Transcription {
  readonly score: Score;
  /** Before to-score (same string twice within 20 ms is one note in the Score). */
  readonly onsets: readonly RecognizedOnset[];
  readonly audioSeconds: number;
}

export function transcribeRecording(
  pcm: Float32Array,
  sampleRate: number,
  calibration: RecordingCalibration,
  opts: TranscribeOptions,
): Transcription {
  const cal = checkCalibration(calibration);
  const instrument = opts.instrument;
  if (cal.instrumentId !== instrument.id) throw new Error('калібрування зроблено для іншого інструмента');
  const progress = opts.onProgress ?? (() => undefined);
  const b = band(pcm.length, sampleRate);
  const W = templateMatrix(cal, sampleRate, N_FFT, b.lo, b.hi);

  progress('spectrum', 0);
  const act = activations(pcm, sampleRate, W, (f) => progress('spectrum', 0.75 * f));
  progress('attacks', 0.75);
  const env = onsetStrength(pcm, sampleRate, FLUX_HOP);
  const flux = findPeaks(env, FLUX_HEIGHT, FLUX_DISTANCE).map((i) => (i * FLUX_HOP) / sampleRate);
  progress('notes', 0.95);
  const onsets = detectOnsets(act, flux, opts.params).map((o): RecognizedOnset => {
    const s = cal.strings[o.row];
    return { stringId: s.stringId, string: s.order, onset: o.onset, strength: o.strength };
  });
  const audioSeconds = pcm.length / sampleRate;
  const score = onsetsToScore(onsets, instrument, { title: opts.title ?? 'Запис', durationSeconds: audioSeconds });
  progress('notes', 1);
  return { score, onsets, audioSeconds };
}
