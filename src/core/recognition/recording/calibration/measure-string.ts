import { onsetStrength } from '../signal/onset-strength';
import { PITCH_TO, pitchAt, templateAt, templateGrid } from './at-pluck';

/**
 * One string's take in the bandura wizard (X2): find its single pluck, then measure it exactly as `calibrateStrings`
 * does (`pitchAt` / `templateAt`, at-pluck.ts). Pure, no Web Audio: runs in the DSP worker and in tests.
 *
 *   flux        spectral flux, hop 256 (as find-plucks.ts); its local maxima are the pluck candidates
 *   pluck       a maximum at ≥ 0.15 s (mic start-up), flux ≥ k × the take's median flux, and the RMS 0.2–0.6 s after it
 *               ≥ 12 dB over the RMS 0.3–0.05 s before it (the 0.6 s must be inside the take); the strongest flux wins
 *   two plucks  another maximum ≥ 0.6 s away, within 6 dB of the pluck twice: flux ≥ ½ of the pluck's, and the RMS
 *               0.2–0.6 s after it (cut at the take end) ≥ the pluck's − 6 dB → `two-plucks`. No rise rule here: a
 *               second pluck while a louder first one still rings changes the RMS by −3 … +3 dB. Closer maxima count
 *               as the same attack (their after-RMS holds the pluck itself). A pluck > 6 dB quieter is ignored
 *   measure     Hz from onset + 0.2 s … min(onset + 1.5 s, end of take), ±`searchCents` around `priorHz`;
 *               template 50–400 ms after the ms-rounded onset (the stored onset, as `calibrateStrings`)
 *
 * k = 6, from `strings-1-21.wav` cut per pluck (0.5 / 1 s before, 1.6 s after): plucks are 13.9–27 × the median;
 * noise-only takes peak at ≤ 1.7 ×; ringing and finger-touch peaks reach 11.8 × but rise ≤ +0.3 dB (or < 12 dB right
 * before a pluck), so the rise rule, not k, rejects them. They also stay out of «two plucks»: ≤ 0.55 of the pluck's
 * flux and ≥ 7 dB under its level. Adjacent strings mixed in 0.8–1.2 s apart: 48 of 60 → `two-plucks`, the other 12
 * are > 6 dB apart.
 * Late pluck: one later than take end − 0.6 s is not a pluck (`no-pluck`); at 2.2 s of a 3 s take it is measured from
 * 0.6 s (string 10: 4.5 cents off). The caller ends the take 1.6 s after the pluck (W14), so neither happens there.
 */
export type StringTake = StringMeasurement | { readonly kind: 'no-pluck' } | { readonly kind: 'two-plucks' };

/** What one string's take gives `calibrationFromStrings` (plain JSON-safe data). */
export interface StringMeasurement {
  readonly kind: 'ok';
  /** Seconds into this take, rounded to ms (X8: stored as `CalibratedString.onset`). */
  readonly onset: number;
  readonly hz: number;
  /** L2-normalised, on `grid`. */
  readonly template: readonly number[];
  readonly grid: { readonly hzStart: number; readonly hzStep: number };
  readonly sampleRate: number;
}

/** Wizard search half-width around a layout prior (X1, W13). */
export const WIZARD_SEARCH_CENTS = 600;
/** Pluck flux ≥ this × the take's median flux. */
export const PLUCK_FLUX_K = 6;

const HOP = 256;
const IGNORE_START = 0.15;
const AFTER_FROM = 0.2;
const AFTER_TO = 0.6;
const BEFORE_FROM = 0.3;
const BEFORE_TO = 0.05;
const RISE_DB = 12;
const SECOND_WITHIN_DB = 6;
const SECOND_FLUX = 10 ** (-SECOND_WITHIN_DB / 20);
const SAME_ATTACK = 0.6;

interface Peak {
  readonly t: number;
  readonly flux: number;
  /** dB of the RMS 0.2–0.6 s after (cut at the take end; from the peak on when that is empty). */
  readonly level: number;
  /** level − dB of the RMS 0.3–0.05 s before. */
  readonly rise: number;
  /** The whole 0.2–0.6 s after is inside the take. */
  readonly full: boolean;
}

export function measureString(x: Float32Array, sampleRate: number, priorHz: number, searchCents = WIZARD_SEARCH_CENTS): StringTake {
  const duration = x.length / sampleRate;
  const env = onsetStrength(x, sampleRate, HOP);
  const first = Math.max(1, Math.ceil((IGNORE_START * sampleRate) / HOP));
  const min = PLUCK_FLUX_K * median(env.subarray(first));

  const peaks: Peak[] = [];
  for (let i = first; i < env.length - 1; i++) {
    if (!(env[i] >= env[i - 1] && env[i] > env[i + 1] && env[i] > 0 && env[i] >= min)) continue;
    const t = (i * HOP) / sampleRate;
    const level = db(t + AFTER_FROM < duration ? rms(x, sampleRate, t + AFTER_FROM, t + AFTER_TO) : rms(x, sampleRate, t, duration));
    const rise = level - db(rms(x, sampleRate, t - BEFORE_FROM, t - BEFORE_TO));
    peaks.push({ t, flux: env[i], level, rise, full: t + AFTER_TO <= duration });
  }
  const pluck = peaks.filter((p) => p.full && p.rise >= RISE_DB).sort((a, b) => b.flux - a.flux || a.t - b.t)[0];
  if (!pluck) return { kind: 'no-pluck' };
  const second = peaks.some(
    (p) => Math.abs(p.t - pluck.t) >= SAME_ATTACK && p.flux >= SECOND_FLUX * pluck.flux && p.level >= pluck.level - SECOND_WITHIN_DB,
  );
  if (second) return { kind: 'two-plucks' };

  const hz = pitchAt(x, sampleRate, pluck.t, Math.min(pluck.t + PITCH_TO, duration), priorHz, searchCents);
  if (hz === null) return { kind: 'no-pluck' };
  const onset = Math.round(pluck.t * 1000) / 1000;
  return { kind: 'ok', onset, hz, template: templateAt(x, sampleRate, onset), grid: templateGrid(sampleRate), sampleRate };
}

function median(v: Float32Array): number {
  if (!v.length) return 0;
  const s = Float32Array.from(v).sort();
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function rms(x: Float32Array, sampleRate: number, from: number, to: number): number {
  const a = Math.max(0, Math.trunc(from * sampleRate));
  const b = Math.min(x.length, Math.trunc(to * sampleRate));
  if (b <= a) return 0;
  let s = 0;
  for (let i = a; i < b; i++) s += x[i] * x[i];
  return Math.sqrt(s / (b - a));
}

/** Floor −240 dB: digital silence before a pluck gives a huge but finite rise. */
const db = (v: number) => 20 * Math.log10(v + 1e-12);
