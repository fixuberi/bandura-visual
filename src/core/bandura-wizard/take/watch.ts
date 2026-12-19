/**
 * When a live wizard take ends (W14), from the microphone's level readings (core/recording `level()` peaks, read a
 * few times a second). It only decides when to stop; whether the take holds one clean pluck is `measureString`'s call
 * on the whole take afterwards (X2).
 *   pluck    a reading at ≥ 0.15 s (mic start-up) with peak ≥ 0.01 (−40 dBFS) and ≥ 4 × (12 dB) the median peak of
 *            the readings 1 … 0.1 s before it (all earlier readings while there are none that old)
 *   end      1.6 s after the pluck reading → 'stop'; no pluck by 6 s → 'stop' (the take then usually measures as
 *            «Не почув щипка»)
 */
export const TAKE_TAIL_SECONDS = 1.6;
export const TAKE_TIMEOUT_SECONDS = 6;

const IGNORE_START = 0.15;
const MIN_PEAK = 0.01;
const RISE = 4;
const FLOOR_FROM = 1;
const FLOOR_TO = 0.1;

/** waiting = «Щипніть…», listening = a pluck was heard («Слухаю…»), stop = end the take now. */
export type TakeStatus = 'waiting' | 'listening' | 'stop';

export interface TakeWatch {
  /** One reading: seconds into the take, peak |sample| since the previous reading (0..1). */
  feed(elapsed: number, peak: number): TakeStatus;
  /** Seconds into the take of the pluck reading; null before one. */
  readonly pluckAt: number | null;
}

export function watchTake(): TakeWatch {
  let readings: { t: number; peak: number }[] = [];
  let pluckAt: number | null = null;
  return {
    get pluckAt() {
      return pluckAt;
    },
    feed(t, peak) {
      if (pluckAt === null && t >= IGNORE_START) {
        const old = readings.filter((r) => r.t >= t - FLOOR_FROM && r.t <= t - FLOOR_TO + 1e-9);
        const floor = median((old.length ? old : readings).map((r) => r.peak));
        if (peak >= MIN_PEAK && peak >= RISE * floor) pluckAt = t;
      }
      readings.push({ t, peak });
      readings = readings.filter((r) => r.t >= t - FLOOR_FROM);
      if (pluckAt !== null) return t >= pluckAt + TAKE_TAIL_SECONDS ? 'stop' : 'listening';
      return t >= TAKE_TIMEOUT_SECONDS ? 'stop' : 'waiting';
    },
  };
}

function median(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
