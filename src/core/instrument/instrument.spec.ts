import { checkInstrument, createInstrument, equalTemperedHz, LAYOUT, MY_BANDURA, MY_BANDURA_MEASURED, STRING_COUNT, type InstrumentDef, type Tuning } from './index';

const myBandura = createInstrument(MY_BANDURA);

const ORDERS = Array.from({ length: 21 }, (_, i) => i + 1);

/** A valid def with ET reference Hz (a "new bandura", N2). */
function etBandura(over: Partial<InstrumentDef> = {}): InstrumentDef {
  const transposition = over.transposition ?? 0;
  return {
    id: 'other',
    name: 'Інша',
    transposition,
    strings: MY_BANDURA.strings.map((s) => ({ ...s, referenceHz: equalTemperedHz(s.writtenMidi, transposition) })),
    ...over,
  };
}

const tuning = (instrumentId: string, hz: (order: number) => number, skip: number[] = []): Tuning => ({
  instrumentId,
  strings: ORDERS.filter((o) => !skip.includes(o)).map((o) => ({ stringId: `s${o}`, hz: hz(o) })),
});

describe('layout (D39)', () => {
  it('has 21 places: id s${order}, groups 5 + 2 + 14, bass → treble', () => {
    expect(STRING_COUNT).toBe(21);
    expect(LAYOUT.map((p) => p.order)).toEqual(ORDERS);
    expect(LAYOUT.map((p) => p.id)).toEqual(ORDERS.map((o) => `s${o}`));
    const count = (g: string) => LAYOUT.filter((p) => p.group === g).length;
    expect([count('bunty'), count('pidbasky'), count('prystrunky')]).toEqual([5, 2, 14]);
  });

  it('every place has a geometry line', () => {
    for (const p of LAYOUT) expect(Object.keys(p.geometry).sort()).toEqual(['x1', 'x2', 'y1', 'y2']);
  });
});

describe('instrument: my bandura preset', () => {
  it('is a valid def: transposition −3, referenceHz = ET + T − 16.4 cents (the PRD table normalized, T2)', () => {
    expect(checkInstrument(MY_BANDURA)).toBe(MY_BANDURA);
    expect(MY_BANDURA.transposition).toBe(-3);
    expect(MY_BANDURA.strings[0].referenceHz).toBeCloseTo(61.153, 3);
    expect(MY_BANDURA.strings[13].referenceHz).toBeCloseTo(489.227, 3);
    MY_BANDURA.strings.forEach((s) => expect(1200 * Math.log2(s.referenceHz / equalTemperedHz(s.writtenMidi, -3))).toBeCloseTo(-16.4, 9));
    expect(MY_BANDURA_MEASURED.strings[0].referenceHz).toBe(59.5); // the table: range midpoints
    expect(MY_BANDURA_MEASURED.strings[13].referenceHz).toBe(490.5);
    expect(MY_BANDURA.strings.map(({ referenceHz: _, ...s }) => s)).toEqual(MY_BANDURA_MEASURED.strings.map(({ referenceHz: _, ...s }) => s));
  });

  it('becomes 21 playable strings with layout id, group and geometry', () => {
    expect(myBandura.strings.map((s) => s.order)).toEqual(ORDERS);
    myBandura.strings.forEach((s, i) => {
      expect(s.id).toBe(`s${s.order}`);
      expect(s.group).toBe(LAYOUT[i].group);
      expect(s.geometry).toEqual(LAYOUT[i].geometry);
    });
    expect(myBandura.strings[6]).toMatchObject({ id: 's7', name: 'ре', writtenMidi: 62, referenceHz: MY_BANDURA.strings[6].referenceHz, hz: MY_BANDURA.strings[6].referenceHz });
  });

  it('exposes id, name and transposition', () => {
    expect(myBandura).toMatchObject({ id: 'my-bandura', name: 'Моя бандура', transposition: -3 });
  });
});

describe('createInstrument', () => {
  it('string id is s${order} whatever order the def lists strings in (critic #8)', () => {
    const def = etBandura();
    const inst = createInstrument({ ...def, strings: [...def.strings].reverse() });
    expect(inst.strings.map((s) => s.id)).toEqual(ORDERS.map((o) => `s${o}`));
  });

  it('no calibration → sounds at referenceHz', () => {
    const inst = createInstrument(MY_BANDURA);
    for (const s of inst.strings) expect(s.hz).toBe(s.referenceHz);
    expect(createInstrument(MY_BANDURA, null).strings[0].hz).toBe(MY_BANDURA.strings[0].referenceHz);
  });

  it("this bandura's calibration → sounds at the measured Hz, reference kept", () => {
    const inst = createInstrument(MY_BANDURA, tuning('my-bandura', (o) => 100 + o));
    inst.strings.forEach((s, i) => {
      expect(s.hz).toBe(101 + i);
      expect(s.referenceHz).toBe(MY_BANDURA.strings[i].referenceHz);
    });
  });

  it("another bandura's calibration → ignored", () => {
    const inst = createInstrument(MY_BANDURA, tuning('other', (o) => 100 + o));
    for (const s of inst.strings) expect(s.hz).toBe(s.referenceHz);
  });

  it('a string missing from the calibration (or with no finite Hz) → its referenceHz', () => {
    const cal = tuning('my-bandura', (o) => (o === 4 ? NaN : 100 + o), [2]);
    const inst = createInstrument(MY_BANDURA, cal);
    expect(inst.strings[0].hz).toBe(101);
    expect(inst.strings[1].hz).toBe(MY_BANDURA.strings[1].referenceHz);
    expect(inst.strings[3].hz).toBe(MY_BANDURA.strings[3].referenceHz);
    expect(inst.strings[4].hz).toBe(105);
  });

  it('exposes the transposition', () => {
    expect(createInstrument(etBandura({ transposition: 2 })).transposition).toBe(2);
  });

  it('rejects an invalid def', () => {
    expect(() => createInstrument({ ...MY_BANDURA, strings: [] })).toThrow(/21/);
  });
});

describe('checkInstrument (critic #12)', () => {
  const s = MY_BANDURA.strings;
  it('accepts a valid def', () => {
    expect(() => checkInstrument(etBandura({ transposition: -5 }))).not.toThrow();
  });

  it.each<[string, Partial<InstrumentDef>, RegExp]>([
    ['empty name', { name: '  ' }, /назви/],
    ['empty id', { id: '' }, /ідентифікатора/],
    ['20 strings', { strings: s.slice(1) }, /має бути 21 струна, а не 20/],
    ['22 strings', { strings: [...s, { ...s[0], order: 22, writtenMidi: 90 }] }, /а не 22/],
    ['orders not 1…21', { strings: s.map((x) => (x.order === 21 ? { ...x, order: 22 } : x)) }, /номери струн/],
    ['a repeated order', { strings: s.map((x) => (x.order === 21 ? { ...x, order: 20 } : x)) }, /номери струн/],
    ['two strings with one note', { strings: s.map((x) => (x.order === 9 ? { ...x, writtenMidi: 64 } : x)) }, /струни 8 і 9 мають однакову ноту/],
    ['a fractional note', { strings: s.map((x) => (x.order === 3 ? { ...x, writtenMidi: 45.5 } : x)) }, /струна 3 без ноти/],
    ['fractional transposition', { transposition: -2.5 }, /транспозиція/],
    ['zero Hz', { strings: s.map((x) => (x.order === 5 ? { ...x, referenceHz: 0 } : x)) }, /струна 5 без частоти/],
    ['infinite Hz', { strings: s.map((x) => (x.order === 5 ? { ...x, referenceHz: Infinity } : x)) }, /струна 5 без частоти/],
  ])('rejects %s', (_label, over, message) => {
    expect(() => checkInstrument({ ...MY_BANDURA, ...over })).toThrow(message);
  });
});

describe('equalTemperedHz (A4 = 440)', () => {
  it('maps written note + transposition to sounding Hz', () => {
    expect(equalTemperedHz(69, 0)).toBe(440);
    expect(equalTemperedHz(81, 0)).toBeCloseTo(880, 9);
    expect(equalTemperedHz(72, -3)).toBeCloseTo(440, 9); // written C5 on a −3 bandura sounds A4
    expect(equalTemperedHz(62, -3)).toBeCloseTo(246.94, 2); // «Моя бандура» string 7 measures 244 (≈ 20 cents flat)
  });
});

describe('mapPitch (written MIDI, exact)', () => {
  it('maps D2, A3, B♭4, D6', () => {
    expect(myBandura.mapPitch(38)?.order).toBe(1);
    expect(myBandura.mapPitch(57)?.order).toBe(6);
    expect(myBandura.mapPitch(70)?.name).toBe('сі♭');
    expect(myBandura.mapPitch(86)?.order).toBe(21);
  });

  it('returns null for chromatic and out-of-range notes', () => {
    expect(myBandura.mapPitch(66)).toBeNull(); // F#4
    expect(myBandura.mapPitch(71)).toBeNull(); // B4
    expect(myBandura.mapPitch(36)).toBeNull();
    expect(myBandura.mapPitch(88)).toBeNull();
  });
});

describe('mapFrequency (nearest sounding Hz within ±50 cents)', () => {
  it('maps measured Hz and near values', () => {
    expect(myBandura.mapFrequency(244)?.order).toBe(7);
    expect(myBandura.mapFrequency(244 * 2 ** (40 / 1200))?.order).toBe(7);
    expect(myBandura.mapFrequency(60)?.order).toBe(1);
  });

  it('returns null beyond 50 cents or for nonsense', () => {
    expect(myBandura.mapFrequency(244 * 2 ** (55 / 1200))).toBeNull();
    expect(myBandura.mapFrequency(20)).toBeNull();
    expect(myBandura.mapFrequency(0)).toBeNull();
  });

  it('follows the calibration, not the reference', () => {
    const up = 2 ** (60 / 1200); // every string 60 cents sharp of the table
    const inst = createInstrument(MY_BANDURA, tuning('my-bandura', (o) => MY_BANDURA.strings[o - 1].referenceHz * up));
    expect(inst.mapFrequency(244 * up)?.order).toBe(7);
    expect(inst.mapFrequency(244 * 2 ** (-5 / 1200))).toBeNull(); // the reference itself is now 65 cents off
  });
});
