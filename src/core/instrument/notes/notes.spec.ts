import { checkInstrument, checkNotes, equalTemperedHz, layoutPrior, MY_BANDURA, noteName, referenceHz, suggestNote, suggestNotes } from '../index';

/** The 21 Hz measured on the real take (spikes/recording-transcribe/out/calibration.json), «Моя бандура». */
const REAL_TAKE_HZ = [
  59.1, 80.16, 90.35, 120.28, 161.35, 180.74, 241.06, 271.85, 291, 324.32, 365.48, 390.98, 432.17, 485.64, 549.81, 583.64, 650.28, 732.64, 787.43, 856.46, 958.82,
];
const NOTES = MY_BANDURA.strings.map((s) => s.writtenMidi);
const T = MY_BANDURA.transposition;
const detune = (hz: number, cents: number) => hz * 2 ** (cents / 1200);

describe('noteName', () => {
  it('Ukrainian pitch class, spelling of spell()', () => {
    const names = [60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71].map(noteName);
    expect(names).toEqual(['до', 'до♯', 'ре', 'мі♭', 'мі', 'фа', 'фа♯', 'соль', 'соль♯', 'ля', 'сі♭', 'сі']);
  });

  it('capital first letter below MIDI 48, as «Моя бандура»', () => {
    expect(noteName(47)).toBe('Сі');
    expect(noteName(48)).toBe('до');
    expect(MY_BANDURA.strings.map((s) => noteName(s.writtenMidi))).toEqual(MY_BANDURA.strings.map((s) => s.name));
  });
});

describe('suggestNote', () => {
  it('round trip: equal-tempered Hz gives back the note, any transposition', () => {
    for (const t of [0, -3, 2]) {
      for (const m of NOTES) {
        const s = suggestNote(equalTemperedHz(m, t), t);
        expect(s.writtenMidi).toBe(m);
        expect(s.cents).toBeCloseTo(0, 6);
      }
    }
  });

  it('the offset is taken off before rounding; cents are what is left', () => {
    const hz = detune(equalTemperedHz(60, 0), -60);
    expect(suggestNote(hz, 0).writtenMidi).toBe(59);
    const s = suggestNote(hz, 0, -60);
    expect(s.writtenMidi).toBe(60);
    expect(s.cents).toBeCloseTo(0, 6);
  });

  it('a tie at exactly half a semitone rounds up (S8)', () => {
    expect(suggestNote(440 * 2 ** ((60.5 - 69) / 12), 0).writtenMidi).toBe(61);
    expect(suggestNote(440 * 2 ** ((60.5 - 69) / 12), -3).writtenMidi).toBe(64);
  });
});

describe('suggestNotes', () => {
  it('real take: all 21 right for a take 0 … ±15 cents off', () => {
    for (const c of [0, -15, -10, -5, 5, 10, 15]) {
      const r = suggestNotes(REAL_TAKE_HZ.map((h) => detune(h, c)), T);
      expect(r.notes.map((n) => n?.writtenMidi)).toEqual(NOTES);
      expect(r.notes.some((n) => n?.clash)).toBe(false);
    }
  });

  it('real take: the take is about 30 cents flat', () => {
    const r = suggestNotes(REAL_TAKE_HZ, T);
    console.info(`[BV-13] offset on the real take: ${r.offsetCents.toFixed(1)} cents`);
    expect(r.offsetCents).toBeLessThan(-25);
    expect(r.offsetCents).toBeGreaterThan(-36);
  });

  it('circular: residuals split around ±50 give an offset near ±50, not 0', () => {
    const hz = [60, 62, 64, 65, 67].map((m, i) => detune(equalTemperedHz(m, 0), i % 2 === 0 ? -48 : 48));
    const r = suggestNotes(hz, 0);
    expect(Math.abs(r.offsetCents)).toBeGreaterThan(45);
    for (const n of r.notes) expect(Math.abs(n!.cents)).toBeLessThan(5); // every string is close to a note once the offset is off
  });

  it('null entries stay null; works with an even count of measurements', () => {
    const hz = [equalTemperedHz(60, 0), null, equalTemperedHz(62, 0), null, equalTemperedHz(64, 0), equalTemperedHz(65, 0)];
    const r = suggestNotes(hz, 0);
    expect(r.notes.map((n) => n?.writtenMidi ?? null)).toEqual([60, null, 62, null, 64, 65]);
    expect(r.offsetCents).toBeCloseTo(0, 1);
  });

  it('empty and all-null: offset 0, all null', () => {
    expect(suggestNotes([], 0)).toEqual({ offsetCents: 0, notes: [] });
    expect(suggestNotes([null, null], -3)).toEqual({ offsetCents: 0, notes: [null, null] });
  });

  it('clash: adjacent strings on one note, the nearer keeps it, the other is flagged and unchanged (S7)', () => {
    const hz = [equalTemperedHz(60, 0), detune(equalTemperedHz(62, 0), -30), detune(equalTemperedHz(62, 0), -10), equalTemperedHz(64, 0)];
    const r = suggestNotes(hz, 0);
    expect(r.notes.map((n) => n!.writtenMidi)).toEqual([60, 62, 62, 64]);
    expect(r.notes.map((n) => n!.clash)).toEqual([false, true, false, false]);
  });
});

describe('wizard helpers (BV-14)', () => {
  it('referenceHz = equal temperament + transposition + offset (W3)', () => {
    expect(referenceHz(69, 0, 0)).toBe(440);
    expect(referenceHz(72, -3, 0)).toBeCloseTo(440, 9);
    expect(1200 * Math.log2(referenceHz(60, -3, -31.1) / equalTemperedHz(60, -3))).toBeCloseTo(-31.1, 9);
  });

  it('layoutPrior = ET of the «Моя бандура» note on that order (X1); unknown order throws', () => {
    expect(MY_BANDURA.strings.map((s) => layoutPrior(s.order, T))).toEqual(NOTES.map((m) => equalTemperedHz(m, T)));
    expect(layoutPrior(1, 0)).toBeCloseTo(equalTemperedHz(38, 0), 9);
    expect(() => layoutPrior(22, T)).toThrow();
  });

  describe('checkNotes (W8, critic #10)', () => {
    const with_ = (changes: Record<number, number | null>) => NOTES.map((m, i) => (i + 1 in changes ? changes[i + 1] : m));

    it('the «Моя бандура» notes pass', () => {
      expect(checkNotes(NOTES)).toEqual([]);
    });

    it('two strings on one note: both named and marked', () => {
      const p = checkNotes(with_({ 12: 69 }));
      expect(p).toEqual([{ orders: [11, 12], message: 'Струни 11 і 12 мають однакову ноту («ля»).' }]);
    });

    it('not rising: the string and the one below it', () => {
      const p = checkNotes(with_({ 5: 57, 6: 55 }));
      expect(p).toHaveLength(1);
      expect(p[0].orders).toEqual([5, 6]);
      expect(p[0].message).toMatch(/^Струна 6 \(«соль»\) нижча за струну 5 \(«ля»\)/);
    });

    it('a missing note, a note out of range, a wrong count', () => {
      expect(checkNotes(with_({ 3: null }))).toEqual([{ orders: [3], message: 'Струна 3: не вибрано ноту.' }]);
      expect(checkNotes(with_({ 1: 23 }))).toEqual([{ orders: [1], message: 'Струна 1: нота поза допустимим діапазоном.' }]);
      expect(checkNotes(with_({ 21: 97 })).map((p) => p.orders)).toEqual([[21]]);
      expect(checkNotes(with_({ 1: 24, 21: 96 }))).toEqual([]);
      expect(checkNotes(NOTES.slice(1))[0]).toEqual({ orders: [], message: 'Має бути 21 струна, а не 20.' });
    });

    it('checkInstrument stays as it was: it does not check rising notes', () => {
      const swapped = { ...MY_BANDURA, strings: MY_BANDURA.strings.map((s) => (s.order === 5 ? { ...s, writtenMidi: 57 } : s.order === 6 ? { ...s, writtenMidi: 55 } : s)) };
      expect(() => checkInstrument(swapped)).not.toThrow();
      expect(checkNotes(swapped.strings.map((s) => s.writtenMidi))).toHaveLength(1);
    });
  });
});
