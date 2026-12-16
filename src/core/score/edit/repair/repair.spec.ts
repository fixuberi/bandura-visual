import { createInstrument, MY_BANDURA } from '../../../instrument';
import { fixture } from '../../../fixtures/load';
import { scoreFromScan } from '../../../recognition';
import { Fraction } from '../../model/fraction';
import type { Note, Score, Staff } from '../../model/score';
import { spell } from '../../model/spelling';
import { applyEdit, referenceStaff, type ScoreEdit } from '../index';

const myBandura = createInstrument(MY_BANDURA);

const q = (n: number, d = 1) => Fraction.of(n, d);
const frac = (f: Fraction) => Fraction.toString(f);

function note(id: string, staff: Staff, start: Fraction, duration: Fraction, x?: number, extra: Partial<Note> = {}): Note {
  const pitchMidi = staff === 'treble' ? 69 : 50;
  return {
    id,
    partId: 'P1',
    staff,
    voice: staff === 'treble' ? 1 : 5,
    pitchMidi,
    spelling: spell(pitchMidi),
    start,
    duration,
    ...(x === undefined ? {} : { scanBox: { page: 1, bbox: [x, staff === 'treble' ? 100 : 300, 28, 24] as [number, number, number, number] } }),
    ...extra,
  };
}

/** Two systems [0, 4) and [4, 8). */
function score(notes: Note[]): Score {
  return {
    id: 's',
    title: 't',
    tempoBpm: 60,
    systems: [
      { index: 0, page: 1, start: q(0), end: q(4) },
      { index: 1, page: 1, start: q(4), end: q(8) },
    ],
    parts: [{ id: 'P1', role: 'bandura' }],
    notes,
    source: 'omr',
  };
}

const edit = (s: Score, e: ScoreEdit) => applyEdit(s, e, myBandura);
const at = (s: Score) => Object.fromEntries(s.notes.map((n) => [n.id, `${frac(n.start)}+${frac(n.duration)}`]));
const systems = (s: Score) => s.systems.map((x) => `${frac(x.start)}-${frac(x.end)}`);

describe('«Зсунути далі» (shift-rest)', () => {
  const base = () =>
    score([
      note('t1', 'treble', q(0), q(1)),
      note('t2', 'treble', q(1), q(1)),
      note('g', 'treble', q(2), q(0), undefined, { grace: { group: 'g1', index: 0 } }),
      note('t3', 'treble', q(2), q(1)),
      note('b1', 'bass', q(1), q(1)),
      note('n', 'treble', q(4), q(1)),
    ]);

  it('від виділеної ноти стан зсувається, попередня нота поглинає зсув, інший стан і система не змінюються', () => {
    const out = edit(base(), { kind: 'shift-rest', ids: ['t2'], by: q(1, 2) });
    expect(at(out)).toMatchObject({ t1: '0+3/2', t2: '3/2+1', g: '5/2+0', t3: '5/2+1', b1: '1+1', n: '4+1' });
    expect(systems(out)).toEqual(['0-4', '4-8']);
  });

  it('назад: попередня нота коротшає; до нуля - відмова (той самий Score)', () => {
    expect(at(edit(base(), { kind: 'shift-rest', ids: ['t2'], by: q(-1, 2) }))).toMatchObject({ t1: '0+1/2', t2: '1/2+1', t3: '3/2+1' });
    const s = base();
    expect(edit(s, { kind: 'shift-rest', ids: ['t2'], by: q(-1) })).toBe(s);
    expect(edit(s, { kind: 'shift-rest', ids: ['t1'], by: q(-1, 2) })).toBe(s); // перед початком системи
  });

  it('за кінець системи - система росте, наступні зсуваються (D18)', () => {
    const out = edit(base(), { kind: 'shift-rest', ids: ['t3'], by: q(3, 2) });
    expect(at(out)).toMatchObject({ t2: '1+5/2', t3: '7/2+1', n: '9/2+1' });
    expect(systems(out)).toEqual(['0-9/2', '9/2-17/2']);
  });

  it('кілька станів у виділенні - кожен від своєї найранішої ноти', () => {
    const out = edit(base(), { kind: 'shift-rest', ids: ['t3', 'b1', 't2'], by: q(1, 4) });
    expect(at(out)).toMatchObject({ t2: '5/4+1', t3: '9/4+1', b1: '5/4+1' });
  });
});

describe('«Вирівняти з іншим станом» (align)', () => {
  // Верхній стан правильний (ноти на x 100…400 = долі 0…3); нижній Audiveris прочитав із загубленою восьмою.
  const base = () =>
    score([
      note('t1', 'treble', q(0), q(1), 100),
      note('t2', 'treble', q(1), q(1), 200),
      note('t3', 'treble', q(2), q(1), 300),
      note('t4', 'treble', q(3), q(1), 400),
      note('b1', 'bass', q(0), q(3, 2), 102),
      note('b2', 'bass', q(3, 2), q(1, 2), 298),
      note('b3', 'bass', q(2), q(1, 2), 330),
      note('b4', 'bass', q(5, 2), q(1, 2), 401),
      note('n', 'treble', q(4), q(1), 100),
    ]);

  it('голівки одна над одною -> один старт; між опорами - зі збереженням тривалостей; кінець до опори тягнеться', () => {
    const out = edit(base(), { kind: 'align', ids: ['b2'], reference: 'auto' });
    expect(at(out)).toMatchObject({ b1: '0+2', b2: '2+1/2', b3: '5/2+1/2', b4: '3+1/2', t1: '0+1', n: '4+1' });
    expect(systems(out)).toEqual(['0-4', '4-8']);
  });

  it('опора за замовчуванням - стан, що заповнює систему; можна вибрати інший', () => {
    const s = base();
    expect(referenceStaff(s, 0, 'P1')).toBe('treble');
    const flipped = edit(s, { kind: 'align', ids: ['t1'], reference: 'bass' });
    expect(at(flipped)).toMatchObject({ t1: '0+1', t2: '1+1/2', t3: '3/2+1', t4: '5/2+1', b2: '3/2+1/2' });
  });

  it('проміжні ноти, що наскочили б на наступну опору, розтягуються лінійно між опорами', () => {
    const s = score([
      note('t1', 'treble', q(0), q(1), 100),
      note('t2', 'treble', q(1), q(1), 300),
      note('t3', 'treble', q(2), q(2), 400),
      note('b1', 'bass', q(0), q(1), 100),
      note('b2', 'bass', q(1), q(1, 2), 200),
      note('b3', 'bass', q(3, 2), q(1, 2), 300),
    ]);
    // b3 під t2 (старт 1); b2 зі збереженням тривалості став би на саму опору -> відрізок [0, 3/2) стискається в [0, 1)
    const out = edit(s, { kind: 'align', ids: 'all', reference: 'treble' });
    expect(at(out)).toMatchObject({ b1: '0+2/3', b2: '2/3+1/3', b3: '1+1/2' });
  });

  it('без рамок або вже вирівняне - той самий Score', () => {
    const plain = score([note('t1', 'treble', q(0), q(1)), note('b1', 'bass', q(1, 2), q(1))]);
    expect(edit(plain, { kind: 'align', ids: 'all', reference: 'auto' })).toBe(plain);
    const done = edit(base(), { kind: 'align', ids: 'all', reference: 'auto' });
    expect(edit(done, { kind: 'align', ids: 'all', reference: 'auto' })).toBe(done);
  });

  it('після останньої опори ноти зсуваються; за кінець - система росте', () => {
    const s = score([
      note('t1', 'treble', q(0), q(1), 100),
      note('t2', 'treble', q(2), q(2), 300),
      note('b1', 'bass', q(0), q(1), 100),
      note('b2', 'bass', q(1), q(1), 300),
      note('b3', 'bass', q(2), q(2), 350),
      note('n', 'treble', q(4), q(1), 100),
    ]);
    const out = edit(s, { kind: 'align', ids: ['b1'], reference: 'treble' });
    expect(at(out)).toMatchObject({ b2: '2+1', b3: '3+2', n: '5+1' });
    expect(systems(out)).toEqual(['0-5', '5-9']);
  });
});

describe('вирівняти всі системи на стор. 1-3 «Про Супруна»', () => {
  const page = (n: number) => ({ parts: [fixture(`omr/audiveris/p${n}.musicxml`)], omrSheet: fixture(`omr/audiveris/p${n}.sheet.xml`) });
  const { score: scanned } = scoreFromScan([page(1), page(2), page(3)]);

  /** Bass onsets that sound with a treble onset whose head is printed above them. */
  const together = (s: Score) => {
    const bandura = s.notes.filter((n) => n.partId === 'P1' && !n.grace && n.scanBox);
    const treble = bandura.filter((n) => n.staff === 'treble');
    return bandura
      .filter((n) => n.staff === 'bass')
      .filter((b) => treble.some((t) => Math.abs(t.scanBox!.bbox[0] - b.scanBox!.bbox[0]) < 10 && t.scanBox!.page === b.scanBox!.page && Fraction.eq(t.start, b.start)))
      .length;
  };

  it('більше голівок одна над одною звучать разом; кількість нот і систем та сама; undo-дружньо (новий Score)', () => {
    const out = edit(scanned, { kind: 'align', ids: 'all', reference: 'auto' });
    expect(out).not.toBe(scanned);
    expect(out.notes).toHaveLength(scanned.notes.length);
    expect(out.systems).toHaveLength(scanned.systems.length);
    const before = together(scanned);
    const after = together(out);
    console.info(`align: разом ${before} -> ${after} басів`);
    expect(after).toBeGreaterThan(before * 1.1);
  });
});
