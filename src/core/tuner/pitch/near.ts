import { estimatePitch, type PitchEstimate } from './estimate';
import { refinePitch } from './refine';
import { SEARCH_MARGIN_CENTS } from './search';

/**
 * The locked / «Вручну» reading (T5, T5b): NSDF on the last W samples of `history` within ±`cents` of `priorHz`
 * (`estimatePitch`), then the fundamental's own FFT peak near it over the last ≤ 0.5 s (`refinePitch`). The NSDF
 * period alone sits up to +16 c sharp of `measurePitch` on stiff strings (strings-1-21.wav s15, s17); the refined Hz
 * agrees with it. `nsdfHz` = the NSDF estimate, `hz` = refined (the NSDF one when the refine finds no peak).
 */
export interface NearPitch extends PitchEstimate {
  readonly nsdfHz: number;
}

/** `history` = the newest samples last; its last `w` samples are the NSDF frame. */
export function pitchNear(history: Float32Array, sampleRate: number, w: number, priorHz: number, cents = SEARCH_MARGIN_CENTS): NearPitch | null {
  if (history.length < w) return null;
  const e = estimatePitch(history.subarray(history.length - w), sampleRate, { priorHz, cents });
  if (!e) return null;
  const refined = refinePitch(history, sampleRate, e.hz);
  return { hz: refined ?? e.hz, nsdfHz: e.hz, clarity: e.clarity, rms: e.rms };
}
