import { Midi } from '@tonejs/midi';
import { Fraction } from '../model/fraction';
import { DEFAULT_TEMPO, newId, type Note, type Part, type Score, type Spelling, type Step, type TimeSig } from '../model/score';

/**
 * Denominators (of a quarter) that notation software writes: plain, triplet, quintuplet, nested triplet (9ths).
 * Any two values on these grids differ by ≥ 1/576 quarter, so a tolerance below that never picks the wrong one.
 */
const NOTATION_GRIDS = [1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 16, 18, 20, 24, 32, 48, 64];
/** Tick rounding only (≈0.6 tick at 480 ppq). */
const TOLERANCE = 1 / 768;
/** Played (humanised) MIDI falls back to the nearest 16th or triplet 16th. */
const PLAYED_GRIDS = [16, 12];

/** Ticks → quarters: exact notation value when the ticks are one, else the nearest played-grid value. */
export function quantize(ticks: number, ppq: number): Fraction {
  const q = ticks / ppq;
  for (const d of NOTATION_GRIDS) {
    const n = Math.round(q * d);
    if (Math.abs(n / d - q) <= TOLERANCE) return Fraction.of(n, d);
  }
  const [best] = PLAYED_GRIDS.map((d) => Fraction.of(Math.round(q * d), d)).sort(
    (a, b) => Math.abs(Fraction.toNumber(a) - q) - Math.abs(Fraction.toNumber(b) - q),
  );
  return best;
}

const SPELL: [Step, number][] = [
  ['C', 0], ['C', 1], ['D', 0], ['E', -1], ['E', 0], ['F', 0],
  ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['B', -1], ['B', 0],
];

/** MIDI has no spelling; pick the D-minor-friendly one (B♭, E♭, F♯, C♯, G♯). */
export function spell(midi: number): Spelling {
  const [step, alter] = SPELL[((midi % 12) + 12) % 12];
  return { step, alter, octave: Math.floor(midi / 12) - 1 };
}

/** Standard MIDI file → Score. Every non-drum track with notes becomes a bandura part, one system. */
export function readMidi(bytes: ArrayBuffer | Uint8Array): Score {
  const midi = new Midi(bytes);
  const ppq = midi.header.ppq;
  const parts: Part[] = [];
  const notes: Note[] = [];
  let end = Fraction.ZERO;

  midi.tracks
    .filter((t) => t.notes.length && t.channel !== 9)
    .forEach((t, ti) => {
      const part: Part = { id: `P${ti + 1}`, role: 'bandura', ...(t.name ? { name: fromMidiText(t.name) } : {}) };
      parts.push(part);
      for (const n of t.notes) {
        const start = quantize(n.ticks, ppq);
        const stop = quantize(n.ticks + n.durationTicks, ppq);
        let duration = Fraction.sub(stop, start);
        if (duration.n <= 0) duration = Fraction.of(Math.max(1, n.durationTicks), ppq);
        end = Fraction.max(end, Fraction.add(start, duration));
        notes.push({
          id: '',
          partId: part.id,
          staff: n.midi >= 60 ? 'treble' : 'bass',
          voice: 1,
          pitchMidi: n.midi,
          spelling: spell(n.midi),
          start,
          duration,
        });
      }
    });

  notes.sort((a, b) => Fraction.cmp(a.start, b.start) || a.pitchMidi - b.pitchMidi);
  notes.forEach((n, i) => (n.id = `n${i + 1}`));

  const timeSigs: TimeSig[] = midi.header.timeSignatures.map((ts) => ({
    start: quantize(ts.ticks, ppq),
    beats: ts.timeSignature[0],
    beatType: ts.timeSignature[1],
  }));

  return {
    id: newId(),
    title: fromMidiText(midi.header.name || ''),
    tempoBpm: Math.round((midi.header.tempos[0]?.bpm ?? DEFAULT_TEMPO) * 1000) / 1000,
    ...(timeSigs.length ? { timeSigs } : {}),
    systems: [{ index: 0, page: 1, start: Fraction.ZERO, end }],
    parts,
    notes,
    source: 'midi',
  };
}

/** MIDI text bytes → string: UTF-8 if valid, else the bytes as Latin-1. */
function fromMidiText(s: string): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff));
  } catch {
    return s;
  }
}
