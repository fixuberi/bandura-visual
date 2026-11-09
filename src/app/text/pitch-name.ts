import type { Spelling } from '../../core/score';

const STEP = { C: 'до', D: 'ре', E: 'мі', F: 'фа', G: 'соль', A: 'ля', B: 'сі' } as const;
const ALTER: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
/** Octave names in the genitive, by scientific octave number (C4 = «до першої октави»). */
const OCTAVE = [
  'субконтроктави',
  'контроктави',
  'великої октави',
  'малої октави',
  'першої октави',
  'другої октави',
  'третьої октави',
  'четвертої октави',
  'п’ятої октави',
];

/** Written note → «фа♯ першої октави». */
export function pitchName({ step, alter, octave }: Spelling): string {
  const name = STEP[step] + (ALTER[alter] ?? '');
  const oct = OCTAVE[octave];
  return oct ? `${name} ${oct}` : `${name}${octave}`;
}

/** «1 ноти немає», «3 нот немає» — genitive after «немає». */
export function notesMissingLabel(count: number): string {
  const word = count % 10 === 1 && count % 100 !== 11 ? 'ноти' : 'нот';
  return `${count} ${word} немає на вашій бандурі`;
}
