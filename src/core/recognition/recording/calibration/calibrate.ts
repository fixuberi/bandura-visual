import { suggestNotes, type Instrument, type SuggestedString } from '../../../instrument';
import { band, forEachBandFrame, N_FFT } from '../signal/band-spectrum';
import { findPlucks } from './find-plucks';
import { measurePitch } from './measure-pitch';
import { CALIBRATION_VERSION, type CalibratedString, type RecordingCalibration } from './model';

/** A string further than this from its referenceHz is a wrong pluck / wrong order, not a detuned string. */
export const MAX_CENTS_FROM_PRESET = 100;
/** Template window after the pluck (spike SPANS): past the attack, before high partials die. */
const TEMPLATE_FROM = 0.05;
const TEMPLATE_TO = 0.4;

/** One row of the result table (shown even when the calibration is rejected). */
export interface MeasuredString {
  readonly stringId: string;
  readonly order: number;
  readonly name: string;
  /** The stored string's written MIDI note (to compare with `suggested`). */
  readonly writtenMidi: number;
  /** The string's referenceHz (what it should sound at). */
  readonly presetHz: number;
  /** null: no pluck found for this string. */
  readonly hz: number | null;
  readonly cents: number | null;
  readonly onset: number | null;
  /** Within ±100 cents of presetHz and higher than the previous string. */
  readonly ok: boolean;
  /** Display only, never stored. null: no Hz, or fewer plucks than strings. */
  readonly suggested: SuggestedString | null;
}

export interface CalibrationResult {
  readonly strings: readonly MeasuredString[];
  /** Ukrainian, for the user; empty = accepted. */
  readonly problems: readonly string[];
  /** null when there are problems. */
  readonly calibration: RecordingCalibration | null;
}

/**
 * A take of every string plucked once, 1 → N, about every 3 s (spike `calibrate.py` + `method_templates.templates`):
 *   plucks      the N strongest flux peaks ≥ 1.5 s apart (find-plucks.ts); string i = the i-th pluck in time
 *   pitch       0.2 s after the pluck … min(1.5 s, next pluck − 50 ms), harmonic search around referenceHz (measure-pitch.ts)
 *   checks      pitches must rise string by string; each within ±100 cents of referenceHz
 *   template    mean |STFT| 50–400 ms after the (ms-rounded) pluck, L2-normalised (signal/band-spectrum.ts)
 *
 *   suggested   per string, the nearest written note of the whole take (`suggestNotes`, not stored): the user sees what
 *               a string really sounds like when it is out of tune; null on every row unless all plucks were found
 *
 * Always against `referenceHz`, never the sounding `hz` (critic #1): an instrument that already plays a calibration
 * gives the same result for the same take, so `cents` stays "vs the reference" and recalibrations cannot drift.
 */
export function calibrateStrings(x: Float32Array, sampleRate: number, instrument: Instrument): CalibrationResult {
  const strings = instrument.strings;
  const plucks = findPlucks(x, sampleRate, strings.length);
  const problems: string[] = [];
  if (plucks.length < strings.length) {
    problems.push(`Знайдено ${plucks.length} щипків замість ${strings.length}: защипніть кожну струну по черзі, з паузою ≈ 3 с.`);
  }

  const measured = strings.map((s, i): MeasuredString => {
    const t = plucks[i];
    if (t === undefined || plucks.length < strings.length) {
      return { stringId: s.id, order: s.order, name: s.name, writtenMidi: s.writtenMidi, presetHz: s.referenceHz, hz: null, cents: null, onset: t ?? null, ok: false, suggested: null };
    }
    const next = plucks.find((o) => o > t + 0.5);
    const end = Math.min(t + 1.5, next !== undefined ? next - 0.05 : t + 1.5);
    const from = Math.trunc((t + 0.2) * sampleRate);
    const to = Math.min(x.length, Math.trunc(end * sampleRate));
    const hz = to - from > 1024 ? measurePitch(x.subarray(from, to), sampleRate, s.referenceHz) : null;
    const cents = hz === null ? null : 1200 * Math.log2(hz / s.referenceHz);
    return { stringId: s.id, order: s.order, name: s.name, writtenMidi: s.writtenMidi, presetHz: s.referenceHz, hz, cents, onset: round(t, 3), ok: cents !== null && Math.abs(cents) <= MAX_CENTS_FROM_PRESET, suggested: null };
  });

  if (plucks.length >= strings.length) {
    for (const m of measured) {
      if (m.hz === null) problems.push(`Струна ${m.order} («${m.name}»): замало звуку після щипка.`);
      else if (!m.ok) problems.push(`Струна ${m.order} («${m.name}»): ${fmtHz(m.hz)} Гц — ${fmtCents(m.cents!)} від пресета ${fmtHz(m.presetHz)} Гц (допуск ±${MAX_CENTS_FROM_PRESET}).`);
    }
    for (let i = 1; i < measured.length; i++) {
      const a = measured[i - 1];
      const b = measured[i];
      if (a.hz !== null && b.hz !== null && !(b.hz > a.hz)) {
        problems.push(`Висота не зростає між струнами ${a.order} і ${b.order}: защипніть струни по черзі від 1 до ${strings.length}.`);
      }
    }
  }
  const notes = plucks.length >= strings.length ? suggestNotes(measured.map((m) => m.hz), instrument.transposition).notes : [];
  const rows = measured.map((m, i) => {
    const row = { ...m, suggested: notes[i] ?? null };
    return i > 0 && m.hz !== null && measured[i - 1].hz !== null && !(m.hz > measured[i - 1].hz!) ? { ...row, ok: false } : row;
  });
  if (problems.length) return { strings: rows, problems, calibration: null };

  const b = band(x.length, sampleRate);
  const calibrated = rows.map((m): CalibratedString => {
    const onset = m.onset!;
    const first = Math.trunc((onset + TEMPLATE_FROM) / b.dt);
    const last = Math.trunc((onset + TEMPLATE_TO) / b.dt);
    const sum = new Float64Array(b.bins);
    let n = 0;
    forEachBandFrame(x, b, (_t, mag) => {
      for (let k = 0; k < b.bins; k++) sum[k] += mag[k];
      n++;
    }, first, last);
    let norm = 0;
    for (let k = 0; k < b.bins; k++) norm += (sum[k] /= Math.max(1, n)) ** 2;
    norm = Math.sqrt(norm) || 1;
    return { stringId: m.stringId, order: m.order, presetHz: m.presetHz, hz: m.hz!, cents: m.cents!, onset, template: Array.from(sum, (v) => v / norm) };
  });
  return {
    strings: rows,
    problems,
    calibration: {
      version: CALIBRATION_VERSION,
      instrumentId: instrument.id,
      sampleRate,
      grid: { hzStart: (b.lo * sampleRate) / N_FFT, hzStep: sampleRate / N_FFT },
      strings: calibrated,
    },
  };
}

function round(v: number, digits: number): number {
  const k = 10 ** digits;
  return Math.round(v * k) / k;
}

const fmtHz = (hz: number) => hz.toFixed(1).replace('.', ',');
const fmtCents = (c: number) => `${c > 0 ? '+' : c < 0 ? '−' : ''}${Math.abs(Math.round(c))} цент`;
