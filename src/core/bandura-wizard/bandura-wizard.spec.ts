import { equalTemperedHz, layoutPrior, MY_BANDURA, noteName, referenceHz, suggestNotes, type InstrumentDef } from '../instrument';
import type { StringMeasurement, StringTake } from '../recognition/recording';
import { emptyRow, TAKE_TIMEOUT_SECONDS, watchTake, wizardBandura, wizardTable, type RowTake, type WizardInput } from './index';

const T = MY_BANDURA.transposition;
const NOTES = MY_BANDURA.strings.map((s) => s.writtenMidi);
const cents = (a: number, b: number) => 1200 * Math.log2(a / b);
const at = (midi: number, t: number, off: number) => equalTemperedHz(midi, t) * 2 ** (off / 1200);
const ok = (hz: number): StringMeasurement => ({ kind: 'ok', onset: 0.5, hz, template: [1, 0], grid: { hzStart: 0, hzStep: 1 }, sampleRate: 48000 });
const take = (result: StringTake, transposition = T): RowTake => ({ result, transposition });
/** Every string measured `off` cents from ET of its «Моя бандура» note. */
const allTakes = (off = -31, t = T) => NOTES.map((m) => take(ok(at(m, t, off)), t));
const input = (over: Partial<WizardInput> = {}): WizardInput => ({ stored: null, transposition: T, manual: emptyRow(), takes: emptyRow(), ...over });
const with_ = <V>(row: readonly V[], order: number, v: V) => row.map((x, i) => (i === order - 1 ? v : x));

describe('wizardTable: a new bandura', () => {
  it('before any take: layout notes, layout priors ±600 cents, ET references, nothing measured', () => {
    const t = wizardTable(input());
    expect(t.rows.map((r) => r.note)).toEqual(NOTES);
    expect(t.rows.every((r) => r.noteSource === 'layout' && r.state === 'unrecorded' && r.hz === null)).toBe(true);
    expect(t.rows.map((r) => r.prior)).toEqual(MY_BANDURA.strings.map((s) => ({ hz: layoutPrior(s.order, T), searchCents: 600 })));
    expect(t.rows[0].referenceHz).toBeCloseTo(equalTemperedHz(NOTES[0], T), 9);
    expect(t).toMatchObject({ problems: [], measured: 0, changed: null });
  });

  it('takes → suggested notes and W3 references (ET + T + the takes\' offset); the priors follow the suggestion', () => {
    const t = wizardTable(input({ takes: allTakes(-31) }));
    expect(t.measured).toBe(21);
    expect(t.rows.map((r) => r.note)).toEqual(NOTES);
    expect(t.rows.every((r) => r.noteSource === 'suggested' && r.state === 'ok')).toBe(true);
    t.rows.forEach((r) => {
      expect(cents(r.referenceHz, equalTemperedHz(r.note, T))).toBeCloseTo(-31, 6);
      expect(r.cents).toBeCloseTo(0, 6);
    });
  });

  it('one take suggests its own row only; the others keep the layout note', () => {
    const t = wizardTable(input({ takes: with_(emptyRow<RowTake>(), 5, take(ok(at(NOTES[4] + 1, T, 0)))) }));
    expect(t.rows[4]).toMatchObject({ note: NOTES[4] + 1, noteSource: 'suggested', state: 'ok' });
    expect(t.rows[3]).toMatchObject({ note: NOTES[3], noteSource: 'layout' });
    expect(t.measured).toBe(1);
  });

  it('a hand-set note wins (W8); > 50 cents from its reference → retune-warning, still measured (X4)', () => {
    const t = wizardTable(input({ takes: allTakes(), manual: with_(emptyRow<number>(), 12, NOTES[11] + 1) }));
    expect(t.rows[11]).toMatchObject({ note: NOTES[11] + 1, noteSource: 'manual', autoNote: NOTES[11], state: 'retune-warning' });
    expect(t.rows[11].cents).toBeCloseTo(-100, 0);
    expect(t.measured).toBe(21);
    expect(t.problems).toEqual([]);
  });

  it('failed takes count as not measured (W14, X2)', () => {
    const takes = with_(with_(allTakes(), 3, take({ kind: 'no-pluck' })), 8, take({ kind: 'two-plucks' }));
    const t = wizardTable(input({ takes }));
    expect(t.rows[2]).toMatchObject({ state: 'no-pluck', hz: null, noteSource: 'layout' });
    expect(t.rows[7].state).toBe('two-plucks');
    expect(t.measured).toBe(19);
  });

  it('X7: |ΔT| ≥ 7 marks every take (prior moved > 600 cents) and drops them from the suggestions; |ΔT| ≤ 6 keeps them', () => {
    const takes = allTakes();
    const far = wizardTable(input({ takes, transposition: T + 7 }));
    expect(far.rows.every((r) => r.state === 'transposition-changed' && r.hz !== null)).toBe(true);
    expect(far.measured).toBe(0);
    expect(far.rows.map((r) => r.noteSource)).toEqual(NOTES.map(() => 'layout'));
    expect(far.rows[0].prior).toEqual({ hz: layoutPrior(1, T + 7), searchCents: 600 });

    const near = wizardTable(input({ takes, transposition: T - 6 }));
    expect(near.measured).toBe(21);
    expect(near.rows.map((r) => r.note)).toEqual(NOTES.map((m) => m + 6)); // same sounding pitch, written 6 higher
    expect(wizardTable(input({ takes, transposition: T + 7 - 7 })).measured).toBe(21); // back: unmarked again
  });

  it('note problems (checkNotes) mark both rows', () => {
    const t = wizardTable(input({ manual: with_(emptyRow<number>(), 8, NOTES[6]) }));
    expect(t.problems).toHaveLength(1);
    expect(t.rows.filter((r) => r.problem).map((r) => r.order)).toEqual([7, 8]);
  });
});

describe('wizardTable: a recalibration', () => {
  /** Stored references ET − 20 cents; string 3 with its own name. */
  const stored: InstrumentDef = {
    ...MY_BANDURA,
    id: 'druha',
    name: 'Друга',
    strings: MY_BANDURA.strings.map((s) => ({ ...s, name: s.order === 3 ? 'Мі·' : s.name, referenceHz: at(s.writtenMidi, T, -20) })),
  };

  it('stored notes and references; unchanged strings are searched ±150 cents around their reference', () => {
    const t = wizardTable(input({ stored }));
    expect(t.rows.every((r) => r.noteSource === 'stored' && r.state === 'unrecorded')).toBe(true);
    expect(t.rows.map((r) => r.referenceHz)).toEqual(stored.strings.map((s) => s.referenceHz));
    expect(t.rows[4].prior).toEqual({ hz: stored.strings[4].referenceHz, searchCents: 150 });
    expect(t.changed).toEqual({ orders: [], transposition: false });
  });

  it('at the stored T the notes stay stored after takes (no suggestion); references kept (W10)', () => {
    const t = wizardTable(input({ stored, takes: allTakes(-45) }));
    expect(t.rows.every((r) => r.noteSource === 'stored')).toBe(true);
    expect(t.rows.map((r) => r.referenceHz)).toEqual(stored.strings.map((s) => s.referenceHz));
    expect(t.rows[0].cents).toBeCloseTo(-25, 6);
    expect(t.measured).toBe(21);
  });

  it('a changed note: ET(new note) + T + the bandura\'s existing offset; ±600 search; W11 names it', () => {
    const t = wizardTable(input({ stored, takes: allTakes(-20), manual: with_(emptyRow<number>(), 12, NOTES[11] + 1) }));
    const offset = suggestNotes(stored.strings.map((s) => s.referenceHz), T).offsetCents;
    expect(offset).toBeCloseTo(-20, 0);
    expect(t.rows[11].referenceHz).toBeCloseTo(referenceHz(NOTES[11] + 1, T, offset), 9);
    expect(t.rows[11].prior).toEqual({ hz: equalTemperedHz(NOTES[11] + 1, T), searchCents: 600 });
    expect(t.rows[10].referenceHz).toBe(stored.strings[10].referenceHz);
    expect(t.changed).toEqual({ orders: [12], transposition: false });
  });
});

describe('wizardBandura (save)', () => {
  it('new: the given id and name, `noteName` names, the table\'s references; a calibration against them', () => {
    const i = input({ takes: allTakes() });
    const t = wizardTable(i);
    const { def, calibration } = wizardBandura(i, t, 'new-id', '  Бандура 2 ');
    expect(def).toMatchObject({ id: 'new-id', name: 'Бандура 2', transposition: T });
    expect(def.strings.map((s) => s.name)).toEqual(NOTES.map(noteName));
    expect(def.strings.map((s) => s.referenceHz)).toEqual(t.rows.map((r) => r.referenceHz));
    expect(calibration.instrumentId).toBe('new-id');
    expect(calibration.strings.map((s) => s.presetHz)).toEqual(t.rows.map((r) => r.referenceHz));
    expect(calibration.strings.map((s) => s.hz)).toEqual(i.takes.map((x) => (x!.result as StringMeasurement).hz));
  });

  it('recalibration: the stored id; unchanged strings keep their spec (name, referenceHz), a changed one is new', () => {
    const stored: InstrumentDef = { ...MY_BANDURA, id: 'druha', strings: MY_BANDURA.strings.map((s) => ({ ...s, name: `${s.name}·`, referenceHz: at(s.writtenMidi, T, -20) })) };
    const i = input({ stored, takes: allTakes(-20), manual: with_(emptyRow<number>(), 12, NOTES[11] + 1) });
    const { def } = wizardBandura(i, wizardTable(i), 'ignored', 'Друга');
    expect(def.id).toBe('druha');
    def.strings.forEach((s, k) => {
      if (k === 11) expect(s).toMatchObject({ name: noteName(NOTES[11] + 1), writtenMidi: NOTES[11] + 1 });
      else expect(s).toEqual(stored.strings[k]);
    });
  });

  it('throws while a string is not measured or a note problem is left', () => {
    const partial = input({ takes: with_(allTakes(), 2, null) });
    expect(() => wizardBandura(partial, wizardTable(partial), 'x', 'a')).toThrow(/Виміряно 20 з 21/);
    const dup = input({ takes: allTakes(), manual: with_(emptyRow<number>(), 8, NOTES[6]) });
    expect(() => wizardBandura(dup, wizardTable(dup), 'x', 'a')).toThrow(/однакову ноту/);
  });
});

describe('watchTake (W14)', () => {
  /** Feeds readings every 50 ms from `from` to `to` s with peak(t); returns the statuses by time. */
  const run = (peak: (t: number) => number, to = 8) => {
    const w = watchTake();
    const out: { t: number; s: string }[] = [];
    for (let k = 1; k * 0.05 <= to + 1e-9; k++) {
      const t = Math.round(k * 50) / 1000;
      const s = w.feed(t, peak(t));
      out.push({ t, s });
      if (s === 'stop') break;
    }
    return { w, out, stopAt: out.at(-1)!.t };
  };

  it('no pluck: «Щипніть» until 6 s, then stop', () => {
    const { out, stopAt, w } = run(() => 0.002);
    expect(stopAt).toBe(TAKE_TIMEOUT_SECONDS);
    expect(out.slice(0, -1).every((o) => o.s === 'waiting')).toBe(true);
    expect(w.pluckAt).toBeNull();
  });

  it('a pluck at 1 s: listening, stop 1.6 s after it', () => {
    const { out, stopAt, w } = run((t) => (t >= 1 && t < 1.1 ? 0.4 : t > 1 ? 0.1 : 0.002));
    expect(w.pluckAt).toBe(1);
    expect(out.find((o) => o.t === 1.05)!.s).toBe('listening');
    expect(stopAt).toBeCloseTo(2.6, 9);
  });

  it('a click in the first 0.15 s and quiet sounds under −40 dBFS are not plucks', () => {
    expect(run((t) => (t <= 0.1 ? 0.5 : 0.002)).w.pluckAt).toBeNull();
    expect(run((t) => (t >= 2 && t < 2.2 ? 0.008 : 0.0005)).w.pluckAt).toBeNull();
  });

  it('a loud room needs 12 dB over its level', () => {
    expect(run((t) => (t >= 2 && t < 2.1 ? 0.15 : 0.05)).w.pluckAt).toBeNull();
    expect(run((t) => (t >= 2 && t < 2.1 ? 0.25 : 0.05)).w.pluckAt).toBe(2);
  });
});
