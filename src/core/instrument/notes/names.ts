import { spell } from '../../score';

const SOLFEGE: Record<string, string> = { C: 'до', D: 'ре', E: 'мі', F: 'фа', G: 'соль', A: 'ля', B: 'сі' };

/**
 * Ukrainian name of a written MIDI note, pitch class only: «до», «до♯», «мі♭», «сі♭» … Spelling is the app's `spell()`
 * (B♭, E♭ flats; F♯, C♯, G♯ sharps). Case as in «Моя бандура»: below MIDI 48 the first letter is capital («Ре» 38).
 */
export function noteName(writtenMidi: number): string {
  const { step, alter } = spell(writtenMidi);
  const name = SOLFEGE[step] + (alter > 0 ? '♯' : alter < 0 ? '♭' : '');
  return writtenMidi < 48 ? name[0].toUpperCase() + name.slice(1) : name;
}
