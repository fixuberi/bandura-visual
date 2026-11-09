import { fixture } from '../fixtures/load';
import { Fraction, importMusicXml, type Note, type Score } from './index';

const F = Fraction.of;
const q = (n: Note) => Fraction.toString(n.start);
const d = (n: Note) => Fraction.toString(n.duration);
const of = (score: Score, partId: string) => score.notes.filter((n) => n.partId === partId);

describe('importMusicXml: no time signature', () => {
  const score = importMusicXml(fixture('musicxml/no-time-signature.musicxml'));

  it('works without <time>; tempo from the metronome mark; title', () => {
    expect(score.timeSigs).toBeUndefined();
    expect(score.tempoBpm).toBe(80);
    expect(score.title).toBe('Без розміру');
    expect(score.source).toBe('musicxml');
  });

  it('reads divisions, rests and measures of any length', () => {
    expect(score.notes.map((n) => [n.pitchMidi, q(n), d(n)])).toEqual([
      [62, '0', '1'],
      [64, '1', '1/2'],
      [65, '3/2', '1/2'],
      [69, '3', '2'],
      [67, '5', '4'],
    ]);
  });

  it('splits systems at <print new-system>', () => {
    expect(score.systems.map((s) => [s.index, s.page, Fraction.toString(s.start), Fraction.toString(s.end)])).toEqual([
      [0, 1, '0', '5'],
      [1, 1, '5', '9'],
    ]);
  });
});

describe('importMusicXml: voice above a 2-staff bandura', () => {
  const score = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));

  it('part role: lyrics → voice, otherwise bandura', () => {
    expect(score.parts).toEqual([
      { id: 'P1', name: 'Голос', role: 'voice' },
      { id: 'P2', name: 'Бандура', role: 'bandura' },
    ]);
    expect(of(score, 'P1').map((n) => n.lyric)).toEqual(['Ой', 'у']);
  });

  it('tempo from <sound tempo>', () => expect(score.tempoBpm).toBe(80));

  it('chords, backup, staves and voices', () => {
    const band = of(score, 'P2').map((n) => `${n.staff}/${n.voice} ${n.pitchMidi}@${q(n)}+${d(n)}`);
    expect(band.sort()).toEqual(
      [
        'treble/1 62@0+1',
        'treble/1 65@0+1',
        'treble/1 69@0+1',
        'treble/1 66@1+1',
        'treble/1 74@2+2',
        'bass/5 38@0+2',
        'bass/5 45@2+2',
        'bass/6 50@0+1',
        'bass/6 55@2+2',
      ].sort(),
    );
  });

  it('spelling keeps the written accidental', () => {
    expect(of(score, 'P1')[1].spelling).toEqual({ step: 'B', alter: -1, octave: 4 });
    expect(of(score, 'P2').find((n) => n.pitchMidi === 66)!.spelling).toEqual({ step: 'F', alter: 1, octave: 4 });
  });

  it('hand words apply on their staff until the next word (per note)', () => {
    const hand = (midi: number) => of(score, 'P2').find((n) => n.pitchMidi === midi)!.hand;
    expect([62, 65, 69].map(hand)).toEqual(['L', 'L', 'L']);
    expect([66, 74].map(hand)).toEqual(['R', 'R']);
    expect([38, 45, 50, 55].map(hand)).toEqual(['R', 'R', 'R', 'R']);
    expect(of(score, 'P1').every((n) => n.hand === undefined)).toBe(true);
  });

  it('one system, unique ids, sorted by start', () => {
    expect(score.systems.length).toBe(1);
    expect(new Set(score.notes.map((n) => n.id)).size).toBe(score.notes.length);
    const starts = score.notes.map((n) => Fraction.toNumber(n.start));
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });
});

describe('importMusicXml: grace notes and tuplets', () => {
  const score = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));

  it('grace notes form one group of 3 at the main note start, duration 0', () => {
    const graces = score.notes.filter((n) => n.grace);
    expect(graces.map((n) => [n.pitchMidi, n.grace!.index, q(n), d(n)])).toEqual([
      [64, 0, '1', '0'],
      [65, 1, '1', '0'],
      [67, 2, '1', '0'],
    ]);
    expect(new Set(graces.map((n) => n.grace!.group)).size).toBe(1);
    const main = score.notes.find((n) => n.pitchMidi === 69 && !n.grace && Fraction.eq(n.start, F(1)))!;
    expect(d(main)).toBe('1');
  });

  it('quintuplet gets exact fifths despite coarse divisions', () => {
    const quint = score.notes.filter((n) => n.tuplet?.actual === 5);
    expect(quint.map(q)).toEqual(['2', '11/5', '12/5', '13/5', '14/5']);
    expect(quint.map(d)).toEqual(Array(5).fill('1/5'));
    expect(quint[0].tuplet).toEqual({ actual: 5, normal: 4 });
  });

  it('nested 3:2 inside 3:2 and a plain triplet', () => {
    const m2 = score.notes.filter((n) => Fraction.cmp(n.start, F(4)) >= 0);
    expect(m2.map((n) => `${n.pitchMidi}@${q(n)}+${d(n)}`)).toEqual([
      '62@4+2/3',
      '64@14/3+2/9',
      '65@44/9+2/9',
      '67@46/9+2/9',
      '69@16/3+2/3',
      '70@6+1/3',
      '72@19/3+1/3',
      '74@20/3+1/3',
    ]);
    expect(m2[1].tuplet).toEqual({ actual: 9, normal: 4 });
  });

  it('tempo 60, one system to the end', () => {
    expect(score.tempoBpm).toBe(60);
    expect(Fraction.toString(score.systems[0].end)).toBe('8');
  });
});

describe('importMusicXml: ties, repeat with volta', () => {
  const score = importMusicXml(fixture('musicxml/tie-and-repeat.musicxml'));

  it('expands m1 |: m2 [1. m3 :| [2. m4 into a linear score and merges ties', () => {
    expect(score.notes.map((n) => `${n.pitchMidi}@${q(n)}+${d(n)}`)).toEqual([
      '62@0+1',
      '69@1+2', // tied A4 m1→m2
      '72@3+1',
      '64@4+2', // volta 1
      '69@6+1', // m2 again: tie-stop without a head stays a note
      '72@7+1',
      '67@8+1', // tied G4 inside volta 2
      '65@9+1',
    ]);
  });

  it('time signature, <sound tempo> beats the metronome mark', () => {
    expect(score.timeSigs).toEqual([{ start: F(0), beats: 2, beatType: 4 }]);
    expect(score.tempoBpm).toBe(120);
  });

  it('systems follow layout lines and repeat jumps', () => {
    expect(score.systems.map((s) => Fraction.toString(s.start))).toEqual(['0', '4', '6', '8']);
    expect(Fraction.toString(score.systems[3].end)).toBe('10');
  });
});

describe('importMusicXml: errors and edge cases', () => {
  it('rejects broken XML and timewise files', () => {
    expect(() => importMusicXml('<score-partwise><part>')).toThrow();
    expect(() => importMusicXml('<score-timewise/>')).toThrow(/timewise/);
  });

  it('new-page starts a new system on the next page; no tempo → 120', () => {
    const xml = `<score-partwise><part-list><score-part id="P1"/></part-list><part id="P1">
      <measure><attributes><divisions>1</divisions></attributes><note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration></note></measure>
      <measure><print new-page="yes"/><note><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration></note></measure>
    </part></score-partwise>`;
    const s = importMusicXml(xml);
    expect(s.tempoBpm).toBe(120);
    expect(s.systems.map((x) => [x.page, Fraction.toString(x.start)])).toEqual([
      [1, '0'],
      [2, '1'],
    ]);
  });

  it('|: :| without voltas plays twice; times="3" three times', () => {
    const m = (pitch: string, bar = '') =>
      `<measure>${bar}<attributes><divisions>1</divisions></attributes><note><pitch><step>${pitch}</step><octave>4</octave></pitch><duration>1</duration></note></measure>`;
    const xml = (times: string) => `<score-partwise><part id="P1">
      ${m('D')}${m('E', '<barline location="left"><repeat direction="forward"/></barline>')}
      ${m('F', `<barline location="right"><repeat direction="backward"${times}/></barline>`)}${m('G')}
    </part></score-partwise>`;
    const steps = (s: Score) => s.notes.map((n) => n.spelling.step).join('');
    expect(steps(importMusicXml(xml('')))).toBe('DEFEFG');
    expect(steps(importMusicXml(xml(' times="3"')))).toBe('DEFEFEFG');
  });
});
