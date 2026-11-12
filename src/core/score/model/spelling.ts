import type { Spelling, Step } from './score';

const SPELL: [Step, number][] = [
  ['C', 0], ['C', 1], ['D', 0], ['E', -1], ['E', 0], ['F', 0],
  ['F', 1], ['G', 0], ['G', 1], ['A', 0], ['B', -1], ['B', 0],
];

/** A MIDI number has no spelling; pick the D-minor-friendly one (B♭, E♭, F♯, C♯, G♯). MIDI import and editing. */
export function spell(midi: number): Spelling {
  const [step, alter] = SPELL[((midi % 12) + 12) % 12];
  return { step, alter, octave: Math.floor(midi / 12) - 1 };
}
