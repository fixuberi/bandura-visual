/**
 * core/score — what a composition is and where it comes from.
 *
 * A Score is LINEAR musical time: notes with exact start/duration in quarters (`Fraction`), repeats already
 * expanded, ties already merged, grace notes grouped. No seconds and no strings here (that is core/timeline).
 *
 * Every importer ends in the same shape; every exporter starts from it:
 *
 *   MusicXML text ─ musicxml/read.ts ─► raw written measures ─ linearize/assemble.ts ─► Score
 *                                       (divisions, backup/forward,   (repeats.ts: |: :| and voltas,
 *                                        chords, voices, staves,       ties.ts: tie → one note,
 *                                        tuplets, graces, words,       hands: «пр.р.»/«л.р.» until next word,
 *                                        tempo, <print> layout)        systems from <print>, role from lyrics)
 *   MIDI bytes ─ midi/read.ts (quantise ticks → fractions, role bandura, one system) ─► Score
 *
 *   Score ─ musicxml/write.ts ─► MusicXML (hands as <words>, round-trips with import)
 *   Score ─ midi/write.ts ─► MIDI bytes
 *   Score ⇄ json/score-json.ts ⇄ plain JSON { schemaVersion: 1, … }, fractions as "n/d" (storage: core/library)
 *
 * Folders: model/ — the data (Score, Note, Fraction, spelling of a MIDI number); musicxml/ and midi/ — one reader +
 * one writer per format; linearize/ — written notation → played order; json/ — the stored form;
 * edit/ — the user's fixes as pure Score → Score functions (M3a, own entry: core/score/edit).
 */
import { Fraction } from './model/fraction';
import type { Score } from './model/score';
import { assembleScore } from './linearize/assemble';
import { readMusicXml } from './musicxml/read';
export { SCAN_BOX_ATTR } from './musicxml/read';
export { newId } from './model/score';
export { spell } from './model/spelling';
import { writeMusicXml } from './musicxml/write';
import { readMidi } from './midi/read';
import { writeMidi } from './midi/write';

export { Fraction };
export { SCORE_SCHEMA_VERSION, scoreFromJson, scoreToJson, type ScoreJson } from './json/score-json';
export type { Hand, Note, Part, PartRole, Score, ScoreSource, Spelling, Staff, Step, System, TimeSig } from './model/score';

/** Partwise MusicXML text → linear Score. Throws on invalid XML or timewise files. */
export function importMusicXml(text: string): Score {
  return checked(assembleScore(readMusicXml(text)));
}

/** Standard MIDI file → Score (all tracks = bandura parts). */
export function importMidi(bytes: ArrayBuffer | Uint8Array): Score {
  return checked(readMidi(bytes));
}

/** Score → MusicXML 4.0 text. */
export function exportMusicXml(score: Score): string {
  return writeMusicXml(sorted(score));
}

/** Score → Standard MIDI file bytes. */
export function exportMidi(score: Score): Uint8Array {
  return writeMidi(sorted(score));
}

/** Invariants every Score leaves this module with. */
function checked(score: Score): Score {
  if (!score.systems.length) throw new Error('Score: no systems');
  for (const n of score.notes) {
    if (n.duration.n < 0 || n.start.n < 0) throw new Error(`Score: negative time on ${n.id}`);
  }
  return score;
}

/** Exporters rely on notes in time order; edited Scores may not be. */
function sorted(score: Score): Score {
  return { ...score, notes: [...score.notes].sort((a, b) => Fraction.cmp(a.start, b.start)) };
}
