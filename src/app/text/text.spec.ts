import { formatTime } from './format-time';
import { notesMissingLabel, pitchName } from './pitch-name';

describe('text', () => {
  it('formats time as m:ss.s', () => {
    expect(formatTime(0)).toBe('0:00.0');
    expect(formatTime(1.54)).toBe('0:01.5');
    expect(formatTime(65.3)).toBe('1:05.3');
    expect(formatTime(-2)).toBe('0:00.0');
  });

  it('names pitches in Ukrainian with octave', () => {
    expect(pitchName({ step: 'F', alter: 1, octave: 4 })).toBe('фа♯ першої октави');
    expect(pitchName({ step: 'B', alter: -1, octave: 2 })).toBe('сі♭ великої октави');
    expect(pitchName({ step: 'C', alter: 0, octave: 9 })).toBe('до9');
  });

  it('agrees «нот» with the number', () => {
    expect(notesMissingLabel(1)).toBe('1 ноти немає на вашій бандурі');
    expect(notesMissingLabel(3)).toBe('3 нот немає на вашій бандурі');
    expect(notesMissingLabel(11)).toBe('11 нот немає на вашій бандурі');
  });
});
