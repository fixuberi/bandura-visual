import { fixture, fixtureFiles } from '../fixtures/load';
import { exportMidi, exportMusicXml, Fraction, importMidi, importMusicXml, type Score } from './index';

/** Comparable view of a Score: everything but ids (grace groups renumbered by first appearance). */
function shape(score: Score, opts: { voice?: boolean } = {}) {
  const groups = new Map<string, number>();
  return {
    tempo: score.tempoBpm,
    timeSigs: score.timeSigs?.map((t) => `${t.beats}/${t.beatType}@${Fraction.toString(t.start)}`),
    systems: score.systems.map((s) => `${s.page}:${Fraction.toString(s.start)}-${Fraction.toString(s.end)}`),
    parts: score.parts.map((p) => `${p.id}:${p.role}`),
    notes: score.notes
      .map((n) => {
        if (n.grace && !groups.has(n.grace.group)) groups.set(n.grace.group, groups.size);
        return [
          n.partId,
          n.staff,
          opts.voice === false ? '' : n.voice,
          n.pitchMidi,
          `${n.spelling.step}${n.spelling.alter}${n.spelling.octave}`,
          Fraction.toString(n.start),
          Fraction.toString(n.duration),
          n.grace ? `g${groups.get(n.grace.group)}.${n.grace.index}` : '',
          n.tuplet ? `${n.tuplet.actual}:${n.tuplet.normal}` : '',
          n.hand ?? '',
          n.lyric ?? '',
        ].join(' ');
      })
      .sort(),
  };
}

describe('MusicXML round trip (import → export → import)', () => {
  for (const file of fixtureFiles('musicxml')) {
    it(file, () => {
      const score = importMusicXml(fixture(file));
      const xml = exportMusicXml(score);
      expect(shape(importMusicXml(xml))).toEqual(shape(score));
    });
  }

  it('writes hands as <words> and splits notes across bars with ties', () => {
    const xml = exportMusicXml(importMusicXml(fixture('musicxml/voice-and-bandura.musicxml')));
    expect(xml).toContain('<words>л.р.</words>');
    expect(xml).toContain('<words>пр.р.</words>');
    const tied = exportMusicXml(importMusicXml(fixture('musicxml/tie-and-repeat.musicxml')));
    expect(tied).toContain('<tie type="start"/>');
    expect(tied).toContain('<time><beats>2</beats><beat-type>4</beat-type></time>');
  });

  it('writes the hand change inside a measure and keeps hands per staff', () => {
    const score = importMusicXml(fixture('musicxml/no-time-signature.musicxml'));
    score.notes.forEach((n, i) => (n.hand = i < 2 ? 'L' : 'R'));
    const again = importMusicXml(exportMusicXml(score));
    expect(again.notes.map((n) => n.hand)).toEqual(['L', 'L', 'R', 'R', 'R']);
  });
});

describe('MIDI round trip (export → import)', () => {
  const comparable = (s: Score) =>
    s.notes
      .filter((n) => !n.grace)
      .map((n) => `${n.pitchMidi}@${Fraction.toString(n.start)}+${Fraction.toString(n.duration)}`)
      .sort();

  it('keeps pitches and exact times incl. quintuplets and nested triplets', () => {
    const score = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    const noGrace: Score = { ...score, notes: score.notes.filter((n) => !n.grace) };
    const back = importMidi(exportMidi(noGrace));
    expect(back.source).toBe('midi');
    expect(back.tempoBpm).toBe(60);
    expect(back.parts).toEqual([{ id: 'P1', name: 'Бандура', role: 'bandura' }]);
    expect(comparable(back)).toEqual(comparable(noGrace));
  });

  it('keeps time signatures and spells B♭ for MIDI 70', () => {
    const score = importMusicXml(fixture('musicxml/tie-and-repeat.musicxml'));
    const back = importMidi(exportMidi(score));
    expect(comparable(back)).toEqual(comparable(score));
    expect(back.timeSigs).toEqual([{ start: Fraction.of(0), beats: 2, beatType: 4 }]);
    expect(back.systems.length).toBe(1);
    const flat = importMidi(exportMidi(importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'))));
    expect(flat.notes.find((n) => n.pitchMidi === 70)!.spelling).toEqual({ step: 'B', alter: -1, octave: 4 });
  });

  it('every MIDI track becomes a bandura part; bass/treble by pitch', () => {
    const back = importMidi(exportMidi(importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'))));
    expect(back.parts.map((p) => p.role)).toEqual(['bandura', 'bandura']);
    expect(back.notes.find((n) => n.pitchMidi === 38)!.staff).toBe('bass');
    expect(back.notes.find((n) => n.pitchMidi === 74)!.staff).toBe('treble');
  });

  it('grace notes are written as short notes before the beat', () => {
    const score = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    const back = importMidi(exportMidi(score));
    const before = back.notes.filter((n) => [64, 65, 67].includes(n.pitchMidi) && Fraction.cmp(n.start, Fraction.of(1)) < 0);
    expect(before.map((n) => Fraction.toString(n.start))).toEqual(['5/8', '3/4', '7/8']);
  });
});
