import { fixture, fixtureFiles } from '../../fixtures/load';
import { scoreFromScan } from '../../recognition';
import { Fraction, importMidi, importMusicXml, exportMidi, scoreFromJson, scoreToJson, type Score } from '../index';

/** Through real JSON text, as IndexedDB / Supabase would see it. */
const viaText = (s: Score) => scoreFromJson(JSON.parse(JSON.stringify(scoreToJson(s))));

describe('Score ↔ JSON (schema 1)', () => {
  for (const file of fixtureFiles('musicxml')) {
    it(`round-trips ${file} losslessly`, () => {
      const score = importMusicXml(fixture(file));
      expect(viaText(score)).toEqual(score);
    });
  }

  it('keeps voice part, lyrics, graces, tuplets and systems', () => {
    const voice = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    expect(voice.parts.some((p) => p.role === 'voice')).toBe(true);
    expect(voice.notes.some((n) => n.lyric)).toBe(true);
    expect(viaText(voice)).toEqual(voice);

    const graces = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    expect(graces.notes.some((n) => n.grace) && graces.notes.some((n) => n.tuplet?.actual === 9)).toBe(true);
    const back = viaText(graces);
    expect(back).toEqual(graces);
    // exact quintuplet / nested-triplet times survive (no floats)
    expect(back.notes.map((n) => Fraction.toString(n.start))).toEqual(graces.notes.map((n) => Fraction.toString(n.start)));
  });

  it('keeps stringOverride, scanBox, rev and an OMR score with pages', () => {
    const { score } = scoreFromScan([fixture('omr/audiveris/p1.musicxml'), fixture('omr/audiveris/p2.musicxml')]);
    score.notes[0].stringOverride = 's7';
    score.notes[1].scanBox = { page: 2, bbox: [10.5, 20, 30, 40] };
    score.rev = 7;
    const back = viaText(score);
    expect(back).toEqual(score);
    expect(new Set(back.systems.map((s) => s.page))).toEqual(new Set([1, 2]));
  });

  it('round-trips a MIDI-imported score', () => {
    const score = importMidi(exportMidi(importMusicXml(fixture('musicxml/tie-and-repeat.musicxml'))));
    expect(viaText(score)).toEqual(score);
  });

  it('writes fractions as "n/d" strings and omits absent fields', () => {
    const score = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    const json = scoreToJson(score);
    expect(json.schemaVersion).toBe(1);
    expect(json.notes.every((n) => /^-?\d+(\/\d+)?$/.test(n.start))).toBe(true);
    expect(json.notes.some((n) => n.start.includes('/'))).toBe(true);
    expect(JSON.stringify(json)).not.toContain('undefined');
    expect('stringOverride' in json.notes[0]).toBe(false);
  });

  it('an old record with `hand` loads and the field is gone', () => {
    const json = scoreToJson(importMusicXml(fixture('musicxml/no-time-signature.musicxml')));
    const old = { ...json, notes: json.notes.map((n, i) => (i === 0 ? { ...n, hand: 'L' } : n)) };
    let back: Score | undefined;
    expect(() => (back = scoreFromJson(JSON.parse(JSON.stringify(old))))).not.toThrow();
    expect(back!.notes.every((n) => !('hand' in n))).toBe(true);
  });

  it('is canonical: same score → same text regardless of key order', () => {
    const score = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    const shuffled: Score = { ...score, notes: score.notes.map((n) => Object.fromEntries(Object.entries(n).reverse()) as never) };
    expect(JSON.stringify(scoreToJson(shuffled))).toBe(JSON.stringify(scoreToJson(score)));
  });

  it('rejects unknown schema versions and malformed documents', () => {
    const json = scoreToJson(importMusicXml(fixture('musicxml/no-time-signature.musicxml')));
    expect(() => scoreFromJson({ ...json, schemaVersion: 2 })).toThrow(/версія схеми/);
    expect(() => scoreFromJson(null)).toThrow();
    expect(() => scoreFromJson({ ...json, notes: [{ ...json.notes[0], start: '0.5' }] })).toThrow(/дріб/);
    expect(() => scoreFromJson({ ...json, systems: 'x' })).toThrow(/systems/);
  });
});
