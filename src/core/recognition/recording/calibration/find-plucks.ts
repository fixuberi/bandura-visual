import { onsetStrength } from '../signal/onset-strength';

const HOP = 256;
/** The take has a pluck every ≈ 3 s; handling noise in between is weaker. */
const MIN_GAP = 1.5;

/**
 * The `n` plucks of a calibration take (spike `calibrate.strongest_onsets`): the n strongest local maxima of the
 * spectral flux (hop 256) that are ≥ 1.5 s apart, chosen strongest first, returned in time order (seconds).
 * Fewer are returned if the take has fewer such peaks.
 */
export function findPlucks(x: Float32Array, sampleRate: number, n: number): number[] {
  const env = onsetStrength(x, sampleRate, HOP);
  const peaks: number[] = [];
  for (let i = 1; i < env.length - 1; i++) if (env[i] >= env[i - 1] && env[i] > env[i + 1]) peaks.push(i);
  peaks.sort((a, b) => env[b] - env[a] || a - b);
  const chosen: number[] = [];
  for (const i of peaks) {
    if (chosen.every((j) => (Math.abs(i - j) * HOP) / sampleRate >= MIN_GAP)) chosen.push(i);
    if (chosen.length === n) break;
  }
  return chosen.map((c) => (c * HOP) / sampleRate).sort((a, b) => a - b);
}
