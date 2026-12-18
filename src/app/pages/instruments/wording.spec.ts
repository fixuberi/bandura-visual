import { MY_BANDURA } from '../../../core/instrument';
import type { StoredCalibration } from '../../../core/library';
import { fakeCalibration } from '../../testing/banduras';
import {
  DEVIATION_LIMIT_CENTS,
  calibrateLabel,
  centsLabel,
  deleteQuestion,
  deviationCents,
  hzLabel,
  metaLine,
  midiLabel,
  stringsLabel,
  transpositionLabel,
} from './wording';

describe('instruments wording', () => {
  it('strings: Ukrainian plural forms', () => {
    expect([1, 2, 4, 5, 11, 12, 20, 21, 22, 25].map(stringsLabel)).toEqual([
      '1 струна',
      '2 струни',
      '4 струни',
      '5 струн',
      '11 струн',
      '12 струн',
      '20 струн',
      '21 струна',
      '22 струни',
      '25 струн',
    ]);
  });

  it('transposition: sign with a real minus, plural of «півтон»', () => {
    expect(transpositionLabel(-3)).toBe('стрій −3 півтони');
    expect(transpositionLabel(0)).toBe('стрій 0 півтонів');
    expect(transpositionLabel(1)).toBe('стрій +1 півтон');
    expect(transpositionLabel(-5)).toBe('стрій −5 півтонів');
  });

  it('midiLabel: lowercase solfège + scientific octave; written 69 on «Моя бандура» (−3) sounds «фа♯4»', () => {
    expect(midiLabel(60)).toBe('до4');
    expect(midiLabel(69)).toBe('ля4');
    expect(midiLabel(69 + MY_BANDURA.transposition)).toBe('фа♯4');
    expect(midiLabel(70)).toBe('сі♭4');
    expect(midiLabel(35)).toBe('сі1');
    expect(midiLabel(63)).toBe('мі♭4');
  });

  it('deviation in cents, its label and the red limit', () => {
    expect(deviationCents(440, 440)).toBe(0);
    expect(deviationCents(880, 440)).toBeCloseTo(1200);
    expect(deviationCents(440 * 2 ** (-18 / 1200), 440)).toBeCloseTo(-18);
    expect(centsLabel(22.4)).toBe('+22');
    expect(centsLabel(-17.6)).toBe('−18');
    expect(centsLabel(0.2)).toBe('0');
    expect(DEVIATION_LIMIT_CENTS).toBe(15);
  });

  it('Hz with a comma, «—» for none', () => {
    expect(hzLabel(368)).toBe('368,0');
    expect(hzLabel(59.46)).toBe('59,5');
    expect(hzLabel(null)).toBe('—');
  });

  it('meta line and the calibrate label, with and without a calibration', () => {
    const createdAt = new Date(2026, 11, 14, 21, 10).getTime();
    const current: StoredCalibration = { id: 'c', instrumentId: MY_BANDURA.id, createdAt, sourceName: 'a.wav', calibration: fakeCalibration(MY_BANDURA) };
    expect(metaLine({ def: MY_BANDURA, current, history: [{ ...current, fits: true }] })).toBe('21 струна · стрій −3 півтони · калібрування 14.12.2026');
    expect(metaLine({ def: { ...MY_BANDURA, transposition: 0 }, current: null, history: [] })).toBe('21 струна · стрій 0 півтонів · не відкалібрована');
    expect(calibrateLabel({ def: MY_BANDURA, current, history: [{ ...current, fits: true }] })).toBe('Перекалібрувати');
    expect(calibrateLabel({ def: MY_BANDURA, current: null, history: [] })).toBe('Калібрувати');
  });
});

describe('deleteQuestion', () => {
  const state = (id: string, name: string) => ({ def: { ...MY_BANDURA, id, name }, current: null, history: [] });
  const all = [state('a', 'Перша'), state('b', 'Друга'), state('c', 'Третя')];

  it('a non-active bandura: title, detail, danger', () => {
    expect(deleteQuestion(all[1], all, 'a')).toEqual({
      title: 'Видалити бандуру «Друга»?',
      detail: 'Разом з історією калібрувань. Композиції лишаються в бібліотеці й гратимуть на іншій бандурі.',
      ok: 'Видалити',
      danger: true,
    });
  });

  it('the active one: + which becomes active (the oldest other)', () => {
    expect(deleteQuestion(all[0], all, 'a').detail).toMatch(/ Активною стане «Друга»\.$/);
    expect(deleteQuestion(all[1], all, 'b').detail).toMatch(/ Активною стане «Перша»\.$/);
  });
});
