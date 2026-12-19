import { noteName } from './names';

/**
 * Written note nearest to a measured pitch, for a bandura with this transposition (sounding MIDI = written + T).
 * A4 = 440 equal temperament lives here, in one place, with that sign.
 */

/** Equal temperament, A4 = 440: the Hz a string with this written note sounds at on a bandura with this transposition. */
export function equalTemperedHz(writtenMidi: number, transposition: number): number {
  return 440 * 2 ** ((writtenMidi + transposition - 69) / 12);
}

export interface SuggestedNote {
  readonly writtenMidi: number;
  /** `noteName(writtenMidi)`. */
  readonly name: string;
  /** Measured pitch minus the note, after removing the offset; in [−50, 50]. */
  readonly cents: number;
}

export interface SuggestedString extends SuggestedNote {
  /** Another adjacent string got the same note and is closer to it: this one's note is left as is, not shifted. */
  readonly clash: boolean;
}

export interface Suggestions {
  /** The take's overall detune vs equal temperament, cents in [−50, 50). */
  readonly offsetCents: number;
  /** One per input; null where the input was null. */
  readonly notes: readonly (SuggestedString | null)[];
}

/** Semitones above A4 (fractional MIDI of the sounding pitch − 69). */
const semis = (hz: number) => 12 * Math.log2(hz / 440);

/**
 * Nearest written note after taking `offsetCents` (the whole instrument's detune) off the pitch.
 * A tie at exactly half a semitone rounds up, towards the higher MIDI note (S8).
 */
export function suggestNote(hz: number, transposition: number, offsetCents = 0): SuggestedNote {
  const adjusted = 69 + semis(hz) - offsetCents / 100;
  const soundingMidi = Math.floor(Math.round((adjusted + 0.5) * 1e9) / 1e9); // 1e-9 absorbs log2 noise at a tie
  const writtenMidi = soundingMidi - transposition;
  return { writtenMidi, name: noteName(writtenMidi), cents: (adjusted - soundingMidi) * 100 };
}

/** Wrap cents into [−50, 50). */
const wrap = (c: number) => c - 100 * Math.floor((c + 50) / 100);

/**
 * S2: the o in [−50, 50) that minimises Σ|wrap(rᵢ − o)| over residuals in cents, scanned at 0.1 cent; none → 0.
 * Circular, because a plain median breaks when the residuals straddle ±50. A residual and the same one ± 100 give the
 * same o, so a caller may measure against the nearest note or against the string's own note.
 */
export function circularMedianCents(residuals: readonly number[]): number {
  let offsetCents = 0;
  if (!residuals.length) return offsetCents;
  let best = Infinity;
  for (let i = 0; i < 1000; i++) {
    const o = -50 + i / 10;
    let cost = 0;
    for (const r of residuals) cost += Math.abs(wrap(r - o));
    if (cost < best - 1e-9) [best, offsetCents] = [cost, o];
  }
  return offsetCents;
}

/**
 * Notes for a whole take (strings in order, null = no measurement).
 *
 * offset (S2)  circular median of each string's cents vs its nearest equal-tempered note: the o in [−50, 50) that
 *              minimises Σ|wrap(rᵢ − o)|. Circular, because a plain median breaks when the residuals straddle ±50
 *              (the real take is ~30 cents flat: string 1 sits two cents from flipping). Scanned at 0.1 cent.
 * clash (S7)   adjacent strings with the same note: the one nearer to it keeps it, the other is flagged `clash`.
 * No measurements → offset 0, all null.
 */
export function suggestNotes(hz: readonly (number | null)[], transposition: number): Suggestions {
  const offsetCents = circularMedianCents(
    hz.flatMap((h) => {
      if (h === null || !(h > 0)) return [];
      const m = semis(h) * 100;
      return [m - 100 * Math.round(m / 100)];
    }),
  );

  const notes: (SuggestedString | null)[] = hz.map((h) => (h === null || !(h > 0) ? null : { ...suggestNote(h, transposition, offsetCents), clash: false }));
  for (let i = 0; i < notes.length; ) {
    const first = notes[i];
    if (!first) { i++; continue; }
    let j = i + 1;
    while (j < notes.length && notes[j] && notes[j]!.writtenMidi === first.writtenMidi) j++;
    if (j - i > 1) {
      let keep = i;
      for (let k = i + 1; k < j; k++) if (Math.abs(notes[k]!.cents) < Math.abs(notes[keep]!.cents)) keep = k;
      for (let k = i; k < j; k++) if (k !== keep) notes[k] = { ...notes[k]!, clash: true };
    }
    i = j;
  }
  return { offsetCents, notes };
}
