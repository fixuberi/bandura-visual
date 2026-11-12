import { createInstrument, myBandura } from '../../instrument';
import type { Timeline } from '../../timeline';
import {
  type BlockRule,
  type BlockSink,
  buildEventTable,
  type EventTable,
  voiceHz,
  windowBlock,
} from './window';

const table = (on: number[], dur = 0.5, end = 10): EventTable => ({
  on: Float64Array.from(on),
  string: Int32Array.from(on, (_, i) => i % 3),
  offT: Float64Array.from(on, (t) => t + dur),
  offIdx: Int32Array.from(on, (_, i) => i),
  end,
  melody: { on: new Float64Array(0), hz: new Float64Array(0), offT: new Float64Array(0), offIdx: new Int32Array(0) },
});

interface Action {
  kind: 'pluck' | 'damp' | 'voiceOn' | 'voiceOff' | 'click' | 'wrap' | 'end';
  arg: number;
  /** Composition travel since the start of the run (s). */
  u: number;
}

/** Runs windowBlock over consecutive blocks of `travel` each, collecting actions with absolute travel. */
function run(
  rule: BlockRule,
  p0: number,
  ev: EventTable,
  blocks: number,
  travel: number,
  beat = 0,
) {
  const actions: Action[] = [];
  let base = 0;
  const sink: BlockSink = {
    pluck: (i, u) => actions.push({ kind: 'pluck', arg: i, u: base + u }),
    damp: (i, u) => actions.push({ kind: 'damp', arg: i, u: base + u }),
    voiceOn: (i, u) => actions.push({ kind: 'voiceOn', arg: i, u: base + u }),
    voiceOff: (i, u) => actions.push({ kind: 'voiceOff', arg: i, u: base + u }),
    click: (u) => actions.push({ kind: 'click', arg: 0, u: base + u }),
    wrap: (u) => actions.push({ kind: 'wrap', arg: 0, u: base + u }),
    end: (u) => actions.push({ kind: 'end', arg: 0, u: base + u }),
  };
  let p = p0;
  for (let b = 0; b < blocks; b++, base += travel) p = windowBlock(rule, p, travel, ev, beat, sink);
  return { actions, p };
}

const label = (a: Action) => `${a.kind}${a.kind === 'pluck' ? a.arg : ''}@${a.u.toFixed(3)}`;
const noLoop: BlockRule = { rate: 1, loopFrom: 0, loopTo: 0 };

describe('windowBlock', () => {
  it('emits each pluck and damp once at its position, across many tiny blocks', () => {
    const ev = table([0, 0.5, 1, 1, 2.75]);
    const { actions } = run(noLoop, 0, ev, 3000, 128 / 48000);
    const plucks = actions.filter((a) => a.kind === 'pluck');
    expect(plucks.map((a) => a.arg)).toEqual([0, 1, 2, 3, 4]);
    plucks.forEach((a) => expect(a.u).toBeCloseTo(ev.on[a.arg], 9));
    expect(actions.filter((a) => a.kind === 'damp').map((a) => a.arg)).toEqual([0, 1, 2, 3, 4]);
  });

  it('includes an event exactly at the start position', () => {
    const { actions } = run(noLoop, 1, table([0, 1, 2]), 1, 0.01);
    expect(actions).toEqual([{ kind: 'pluck', arg: 1, u: 0 }]);
  });

  it('loop wrap: events up to loopTo, wrap, then from loopFrom (inclusive), nothing doubled', () => {
    const ev = table([1, 1.5, 2, 2.99, 3], 0.25);
    const rule: BlockRule = { rate: 1, loopFrom: 1, loopTo: 3 };
    // Start at 2.5 and run 3 s in blocks that do not line up with the wrap.
    const { actions, p } = run(rule, 2.5, ev, 300, 0.01);
    expect(actions.filter((a) => a.kind !== 'damp').map(label)).toEqual([
      'pluck3@0.490',
      'wrap@0.500',
      'pluck0@0.500',
      'pluck1@1.000',
      'pluck2@1.500',
      'pluck3@2.490',
      'wrap@2.500',
      'pluck0@2.500',
    ]);
    expect(p).toBeCloseTo(1.5, 9);
    // Damps follow the plucks, except for the note cut by the wrap (2.99 + 0.25 > loopTo).
    expect(actions.filter((a) => a.kind === 'damp').map(label)).toEqual([
      'damp@0.750',
      'damp@1.250',
      'damp@1.750',
      'damp@2.750',
    ]);
  });

  it('wraps several times inside one long block', () => {
    const { actions } = run({ rate: 1, loopFrom: 0, loopTo: 1 }, 0, table([0.5]), 1, 3.2);
    expect(actions.filter((a) => a.kind === 'wrap').map((a) => a.u)).toEqual([1, 2, 3]);
    expect(actions.filter((a) => a.kind === 'pluck').map((a) => a.u)).toEqual([0.5, 1.5, 2.5]);
  });

  it('tempo: same travel, audio offset = travel / rate', () => {
    const slow: BlockRule = { rate: 0.25, loopFrom: 0, loopTo: 0 };
    const { actions } = run(slow, 0, table([0.5]), 2000, (0.25 * 128) / 48000);
    const pluck = actions.find((a) => a.kind === 'pluck')!;
    expect(pluck.u / slow.rate).toBeCloseTo(2, 9); // 0.5 s of music at 25 % = 2 s of audio
  });

  it('ends at the timeline end without a loop and stops there', () => {
    const { actions, p } = run(noLoop, 9.5, table([9.6], 1, 10), 3, 0.3);
    expect(actions.map((a) => a.kind)).toEqual(['pluck', 'end', 'end']);
    expect(actions[1].u).toBeCloseTo(0.5, 9);
    expect(p).toBe(10);
  });

  it('metronome: a click on every ♩, none doubled at block edges or loop wraps', () => {
    const beat = 60 / 80; // ♩ = 80
    const plain = run(noLoop, 0, table([], 0, 100), 1000, 0.0071, beat).actions.map((a) => a.u);
    expect(plain.length).toBe(Math.floor(7.1 / beat) + 1);
    plain.forEach((u, k) => expect(u).toBeCloseTo(k * beat, 9));

    const looped = run(
      { rate: 1, loopFrom: 0.75, loopTo: 2.25 },
      0,
      table([], 0, 100),
      400,
      0.01,
      beat,
    ).actions;
    expect(looped.map((a) => `${a.kind}@${a.u.toFixed(2)}`)).toEqual([
      'click@0.00',
      'click@0.75',
      'click@1.50',
      'wrap@2.25',
      'click@2.25', // = position 0.75
      'click@3.00',
      'wrap@3.75',
      'click@3.75',
    ]);
  });

  it('does nothing when paused', () => {
    expect(run({ rate: 0, loopFrom: 0, loopTo: 0 }, 1, table([1]), 3, 0.1).actions).toEqual([]);
  });
});

describe('buildEventTable', () => {
  it('uses instrument string order, sorts offsets, skips unknown strings', () => {
    const geometry = { x1: 0, y1: 0, x2: 0, y2: 1 };
    const inst = createInstrument({
      id: 'x',
      name: 'x',
      strings: [
        { id: 'b', order: 2, group: 'bunty', name: 'b', writtenMidi: 62, hz: 200, geometry },
        { id: 'a', order: 1, group: 'bunty', name: 'a', writtenMidi: 60, hz: 100, geometry },
      ],
    });
    const tl: Timeline = {
      events: [
        { stringId: 'b', noteId: 'n1', tOn: 0, tOff: 3, grace: false },
        { stringId: 'zz', noteId: 'n2', tOn: 0.5, tOff: 1, grace: false },
        { stringId: 'a', noteId: 'n3', tOn: 1, tOff: 2, grace: true },
      ],
      missing: [],
      melody: [],
      systemTimes: [0],
      duration: 3,
    };
    const t = buildEventTable(tl, inst);
    expect([...t.on]).toEqual([0, 1]);
    expect([...t.string]).toEqual([1, 0]);
    expect([...t.offT]).toEqual([2, 3]);
    expect([...t.offIdx]).toEqual([1, 0]);
    expect(t.end).toBe(3);
  });
});

describe('windowBlock: melody (voice part)', () => {
  /** Strings empty; voice notes [on, off] in composition seconds. */
  const sung = (notes: [number, number][], end = 10): EventTable => {
    const ev = table([], 0.5, end);
    const offOrder = notes.map((_, i) => i).sort((a, b) => notes[a][1] - notes[b][1]);
    ev.melody = {
      on: Float64Array.from(notes, (n) => n[0]),
      hz: Float64Array.from(notes, () => 440),
      offT: Float64Array.from(offOrder, (i) => notes[i][1]),
      offIdx: Int32Array.from(offOrder),
    };
    return ev;
  };
  const voiceLabel = (a: Action) => `${a.kind}${a.arg}@${a.u.toFixed(3)}`;

  it('each voice note starts and stops once, overlaps allowed, across tiny blocks', () => {
    const { actions } = run(noLoop, 0, sung([[0.5, 1.5], [1, 1.2], [1.5, 2]]), 1000, 128 / 48000);
    expect(actions.filter((a) => a.kind.startsWith('voice')).map(voiceLabel)).toEqual([
      'voiceOn0@0.500',
      'voiceOn1@1.000',
      'voiceOff1@1.200',
      'voiceOn2@1.500',
      'voiceOff0@1.500',
      'voiceOff2@2.000',
    ]);
  });

  it('loop: replays voice notes each lap; a note cut by the wrap gets no off (the wrap releases it)', () => {
    const { actions } = run({ rate: 1, loopFrom: 1, loopTo: 2 }, 0.5, sung([[1.2, 2.5]]), 260, 0.01);
    expect(actions.filter((a) => a.kind !== 'damp').map(voiceLabel)).toEqual([
      'voiceOn0@0.700',
      'wrap0@1.500',
      'voiceOn0@1.700',
      'wrap0@2.500',
    ]);
  });

  it('buildEventTable: melody sorted, Hz in the bandura tuning', () => {
    const tl: Timeline = {
      events: [],
      missing: [],
      melody: [
        { noteId: 'b', pitchMidi: 66, tOn: 1, tOff: 1.5 },
        { noteId: 'a', pitchMidi: 62, tOn: 0, tOff: 2 },
      ],
      systemTimes: [0],
      duration: 2,
    };
    const m = buildEventTable(tl, myBandura).melody;
    expect([...m.on]).toEqual([0, 1]);
    expect(m.hz[0]).toBe(244); // D4 = string «ре», not 293.7 Hz
    expect(m.hz[1]).toBeCloseTo(292 * 2 ** (1 / 12), 9); // F♯4: no string, a semitone over «фа»
    expect([...m.offT]).toEqual([1.5, 2]);
    expect([...m.offIdx]).toEqual([1, 0]);
  });

  it('voiceHz: equal temperament without strings', () => {
    expect(voiceHz(69, createInstrument({ id: 'x', name: 'x', strings: [] }))).toBe(440);
    expect(voiceHz(81, createInstrument({ id: 'x', name: 'x', strings: [] }))).toBe(880);
  });
});
