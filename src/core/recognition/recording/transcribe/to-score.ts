import type { Instrument } from '../../../instrument';
import { Fraction, newId, spell, type Note, type Score } from '../../../score';

/** Q13b: free time. At 60 BPM one quarter = one second, so a start in quarters is the onset in seconds. */
export const RECORDING_TEMPO = 60;
/**
 * A note lasts until the next onset of the same string, at most this long. The take does not say when a string is
 * damped, and a bandura string rings for seconds; 2 s keeps the piano-roll readable and still covers a held chord.
 */
export const MAX_NOTE_SECONDS = 2;
/** Shortest note kept apart from the previous one on its string (closer = the same pluck seen twice). */
const MIN_NOTE_SECONDS = 0.02;
export const RECORDING_PART_ID = 'P1';

/**
 * Onsets → Score, the same shape every importer produces (core/score): one bandura part, notes with the WRITTEN pitch
 * of their string (so `mapPitch` puts them back on that string), spelling and staff from the pitch (bass below C4),
 * times in milliseconds as exact fractions of a quarter, ids n1, n2… in time order (same take → same content hash).
 * One system from 0 to the end of the take: free play has no lines to split into; looping works on any selection.
 */
export function onsetsToScore(
  onsets: readonly { stringId: string; onset: number }[],
  instrument: Instrument,
  opts: { title: string; durationSeconds: number },
): Score {
  const byId = new Map(instrument.strings.map((s) => [s.id, s]));
  const ms = (sec: number) => Math.max(0, Math.round(sec * 1000));
  const sorted = [...onsets].sort((a, b) => a.onset - b.onset || order(a.stringId) - order(b.stringId));
  function order(id: string): number {
    return byId.get(id)?.order ?? 0;
  }

  const kept: { stringId: string; start: number }[] = [];
  const last = new Map<string, number>();
  for (const o of sorted) {
    const start = ms(o.onset);
    const prev = last.get(o.stringId);
    if (!byId.has(o.stringId) || (prev !== undefined && start - prev < MIN_NOTE_SECONDS * 1000)) continue;
    last.set(o.stringId, start);
    kept.push({ stringId: o.stringId, start });
  }

  const nextStart: number[] = [];
  const seen = new Map<string, number>();
  for (let i = kept.length - 1; i >= 0; i--) {
    nextStart[i] = seen.get(kept[i].stringId) ?? Infinity;
    seen.set(kept[i].stringId, kept[i].start);
  }
  let end = ms(opts.durationSeconds);
  const notes: Note[] = kept.map((k, i) => {
    const length = Math.min(MAX_NOTE_SECONDS * 1000, nextStart[i] - k.start);
    end = Math.max(end, k.start + length);
    const midi = byId.get(k.stringId)!.writtenMidi;
    return {
      id: `n${i + 1}`,
      partId: RECORDING_PART_ID,
      staff: midi >= 60 ? 'treble' : 'bass',
      voice: 1,
      pitchMidi: midi,
      spelling: spell(midi),
      start: Fraction.of(k.start, 1000),
      duration: Fraction.of(length, 1000),
    };
  });

  return {
    id: newId(),
    title: opts.title,
    tempoBpm: RECORDING_TEMPO,
    systems: [{ index: 0, page: 1, start: Fraction.ZERO, end: Fraction.of(end, 1000) }],
    parts: [{ id: RECORDING_PART_ID, name: 'Бандура', role: 'bandura' }],
    notes,
    source: 'recording',
  };
}
