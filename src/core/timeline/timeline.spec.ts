import { fixture } from '../fixtures/load';
import { myBandura } from '../instrument';
import { Fraction, importMusicXml, type Note, type Score } from '../score';
import { buildTimeline } from './index';

const F = Fraction.of;
const close = (a: number[], b: number[]) => {
  expect(a.length).toBe(b.length);
  a.forEach((x, i) => expect(x).toBeCloseTo(b[i], 9));
};

/** Hand-made Score at ♩=60 (1 quarter = 1 s), one bandura part. */
function score(notes: (Partial<Note> & Pick<Note, 'pitchMidi' | 'start'>)[]): Score {
  return {
    id: 't',
    title: '',
    tempoBpm: 60,
    systems: [{ index: 0, page: 1, start: F(0), end: F(4) }],
    parts: [{ id: 'B', role: 'bandura' }],
    notes: notes.map((n, i) => ({
      id: `n${i + 1}`,
      partId: 'B',
      staff: 'treble',
      voice: 1,
      spelling: { step: 'D', alter: 0, octave: 4 },
      duration: n.grace ? F(0) : F(1),
      ...n,
    })),
    source: 'musicxml',
  };
}

describe('buildTimeline from MusicXML', () => {
  it('skips the voice part, sends chromatic notes to missing, copies hands, uses tempo', () => {
    const s = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    const t = buildTimeline(s, myBandura);
    const voiceIds = new Set(s.notes.filter((n) => n.partId === 'P1').map((n) => n.id));
    expect(t.events.some((e) => voiceIds.has(e.noteId))).toBe(false);
    expect(t.missing.map((n) => n.pitchMidi)).toEqual([66]); // F#4
    expect(t.events.length).toBe(8);

    const d4 = t.events.find((e) => e.stringId === 's7')!; // D4, ♩=80 → 0.75 s per quarter
    expect([d4.tOn, d4.tOff, d4.hand, d4.grace]).toEqual([0, 0.75, 'L', false]);
    expect(t.events.find((e) => e.stringId === 's1')!.hand).toBe('R'); // D2 on the bass staff
    expect(t.duration).toBe(3);
  });

  it('grace group of 3: (n−k)·60 ms before the main note', () => {
    const t = buildTimeline(importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml')), myBandura);
    const graces = t.events.filter((e) => e.grace);
    close(graces.map((e) => e.tOn), [0.82, 0.88, 0.94]);
    close(graces.map((e) => e.tOff), [0.88, 0.94, 1]);
    expect(t.events.find((e) => !e.grace && e.stringId === 's11')!.tOn).toBe(1); // A4 stays on the beat
  });

  it('quintuplet seconds are exact fifths', () => {
    const t = buildTimeline(importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml')), myBandura);
    const ids = ['s14', 's15', 's16', 's17', 's18']; // D5..A5
    close(ids.map((id) => t.events.find((e) => e.stringId === id && e.tOn >= 2 && e.tOn < 3)!.tOn), [2, 2.2, 2.4, 2.6, 2.8]);
  });

  it('systemTimes and duration follow the expanded repeat', () => {
    const t = buildTimeline(importMusicXml(fixture('musicxml/tie-and-repeat.musicxml')), myBandura);
    expect(t.systemTimes).toEqual([0, 2, 3, 4]);
    expect(t.duration).toBe(5);
    const a4 = t.events.filter((e) => e.stringId === 's11');
    expect(a4.map((e) => [e.tOn, e.tOff])).toEqual([
      [0.5, 1.5], // tie merged: one pluck
      [3, 3.5],
    ]);
  });
});

describe('buildTimeline rules', () => {
  it('grace Δ shrinks to gap / n when the previous event is close', () => {
    const t = buildTimeline(
      score([
        { pitchMidi: 62, start: F(0), duration: F(1, 10) },
        { pitchMidi: 64, start: F(1, 10), grace: { group: 'g', index: 0 } },
        { pitchMidi: 65, start: F(1, 10), grace: { group: 'g', index: 1 } },
        { pitchMidi: 67, start: F(1, 10), grace: { group: 'g', index: 2 } },
        { pitchMidi: 69, start: F(1, 10) },
      ]),
      myBandura,
    );
    close(t.events.filter((e) => e.grace).map((e) => e.tOn), [0, 1 / 30, 2 / 30]);
  });

  it('graces before the first note clamp at 0; chord graces share a slot', () => {
    const t = buildTimeline(
      score([
        { pitchMidi: 64, start: F(0), grace: { group: 'g', index: 0 } },
        { pitchMidi: 67, start: F(0), grace: { group: 'g', index: 0 } },
        { pitchMidi: 65, start: F(0), grace: { group: 'g', index: 1 } },
        { pitchMidi: 69, start: F(0) },
      ]),
      myBandura,
    );
    const g = t.events.filter((e) => e.grace);
    expect(g.map((e) => e.tOn)).toEqual([0, 0, 0]);
  });

  it('same string, same tOn → one event with the longest tOff', () => {
    const t = buildTimeline(
      score([
        { pitchMidi: 62, start: F(0), duration: F(1) },
        { pitchMidi: 62, start: F(0), duration: F(2), staff: 'bass', hand: 'R' },
      ]),
      myBandura,
    );
    expect(t.events).toEqual([{ stringId: 's7', noteId: 'n1', tOn: 0, tOff: 2, hand: 'R', grace: false }]);
  });

  it('a ringing string is cut at its next pluck', () => {
    const t = buildTimeline(
      score([
        { pitchMidi: 62, start: F(0), duration: F(2) },
        { pitchMidi: 62, start: F(1), duration: F(1) },
        { pitchMidi: 64, start: F(0), duration: F(3) },
      ]),
      myBandura,
    );
    expect(t.events.map((e) => [e.stringId, e.tOn, e.tOff])).toEqual([
      ['s7', 0, 1],
      ['s8', 0, 3],
      ['s7', 1, 2],
    ]);
  });

  it('stringOverride beats mapPitch; unknown override → missing', () => {
    const t = buildTimeline(
      score([
        { pitchMidi: 66, start: F(0), stringOverride: 's10' },
        { pitchMidi: 62, start: F(1), stringOverride: 'nope' },
      ]),
      myBandura,
    );
    expect(t.events.map((e) => e.stringId)).toEqual(['s10']);
    expect(t.missing.map((n) => n.id)).toEqual(['n2']);
  });

  it('events are sorted by time, then string order', () => {
    const t = buildTimeline(
      score([
        { pitchMidi: 86, start: F(0) },
        { pitchMidi: 38, start: F(0) },
        { pitchMidi: 62, start: F(1, 2) },
      ]),
      myBandura,
    );
    expect(t.events.map((e) => e.stringId)).toEqual(['s1', 's21', 's7']);
  });
});

describe('buildTimeline: melody (voice part, F16)', () => {
  it('voice notes go to melody with the same seconds; never to events or missing', () => {
    const s = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    expect(s.parts.find((p) => p.id === 'P1')!.role).toBe('voice');
    const t = buildTimeline(s, myBandura);
    // A4, B♭4 quarters at ♩=80 → 0.75 s each; the half rest is not a note.
    expect(t.melody.map((m) => [m.pitchMidi, m.tOn, m.tOff])).toEqual([
      [69, 0, 0.75],
      [70, 0.75, 1.5],
    ]);
    const ids = new Set(t.melody.map((m) => m.noteId));
    expect(s.notes.filter((n) => ids.has(n.id)).every((n) => n.partId === 'P1')).toBe(true);
    expect(t.missing.some((n) => ids.has(n.id))).toBe(false);
    expect(t.events.some((e) => ids.has(e.noteId))).toBe(false);
  });

  it('chromatic voice notes are not missing; grace notes use the O10 rule; duration covers the voice', () => {
    const base = score([{ pitchMidi: 62, start: F(0) }]);
    const s: Score = {
      ...base,
      parts: [...base.parts, { id: 'V', role: 'voice' }],
      notes: [
        ...base.notes,
        ...([
          [66, F(1), F(1), undefined], // F♯4: no string, still sung
          [71, F(3), F(0), { group: 'g', index: 0 }],
          [72, F(3), F(3), undefined], // ends at 6 s, past the system end (4)
        ] as const).map(([pitchMidi, start, duration, grace], i): Note => ({
          id: `v${i}`,
          partId: 'V',
          staff: 'treble',
          voice: 1,
          pitchMidi,
          spelling: { step: 'C', alter: 0, octave: 5 },
          start,
          duration,
          ...(grace ? { grace } : {}),
        })),
      ],
    };
    const t = buildTimeline(s, myBandura);
    expect(t.missing).toEqual([]);
    expect(t.events).toHaveLength(1);
    expect(t.melody.map((m) => [m.pitchMidi, m.tOn, m.tOff])).toEqual([
      [66, 1, 2],
      [71, 2.94, 3],
      [72, 3, 6],
    ]);
    expect(t.duration).toBe(6);
  });

  it('no voice part → empty melody', () => {
    expect(buildTimeline(score([{ pitchMidi: 62, start: F(0) }]), myBandura).melody).toEqual([]);
  });
});

