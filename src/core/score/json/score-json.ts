/**
 * Score ↔ plain JSON for storage (core/library, later Supabase `doc jsonb`).
 *
 * Fractions become strings "n" / "n/d" (exact integers, no floats); every object is rebuilt with a fixed key order and
 * without `undefined`, so `JSON.stringify(scoreToJson(s))` is canonical — the library hashes it. `schemaVersion` lets
 * a later format migrate old documents; an unknown version is rejected rather than misread.
 */
import { Fraction } from '../model/fraction';
import type { Hand, Note, Part, PartRole, Score, ScoreSource, Staff, Step, System, TimeSig } from '../model/score';

export const SCORE_SCHEMA_VERSION = 1;

/** Stored form of a Score (schema 1). Same fields as Score; times as "n/d" strings. */
export interface ScoreJson {
  schemaVersion: 1;
  id: string;
  title: string;
  tempoBpm: number;
  source: ScoreSource;
  rev?: number;
  timeSigs?: { start: string; beats: number; beatType: number }[];
  systems: { index: number; page: number; start: string; end: string }[];
  parts: { id: string; name?: string; role: PartRole }[];
  notes: NoteJson[];
}

export interface NoteJson {
  id: string;
  partId: string;
  staff: Staff;
  voice: number;
  pitchMidi: number;
  spelling: { step: Step; alter: number; octave: number };
  start: string;
  duration: string;
  grace?: { group: string; index: number };
  tuplet?: { actual: number; normal: number };
  hand?: Hand;
  stringOverride?: string;
  scanBox?: { page: number; bbox: [number, number, number, number] };
  lyric?: string;
}

export function scoreToJson(score: Score): ScoreJson {
  return {
    schemaVersion: SCORE_SCHEMA_VERSION,
    id: score.id,
    title: score.title,
    tempoBpm: score.tempoBpm,
    source: score.source,
    ...(score.rev !== undefined ? { rev: score.rev } : {}),
    ...(score.timeSigs ? { timeSigs: score.timeSigs.map((t) => ({ start: frac(t.start), beats: t.beats, beatType: t.beatType })) } : {}),
    systems: score.systems.map((s) => ({ index: s.index, page: s.page, start: frac(s.start), end: frac(s.end) })),
    parts: score.parts.map((p) => ({ id: p.id, ...(p.name !== undefined ? { name: p.name } : {}), role: p.role })),
    notes: score.notes.map(noteToJson),
  };
}

/** Throws (Ukrainian message) on an unknown schema version or a malformed document. */
export function scoreFromJson(json: unknown): Score {
  const o = obj(json, 'документ');
  if (o['schemaVersion'] !== SCORE_SCHEMA_VERSION) throw new Error(`невідома версія схеми: ${String(o['schemaVersion'])}`);
  const score: Score = {
    id: str(o['id'], 'id'),
    title: str(o['title'], 'title'),
    tempoBpm: num(o['tempoBpm'], 'tempoBpm'),
    systems: arr(o['systems'], 'systems').map(systemFromJson),
    parts: arr(o['parts'], 'parts').map(partFromJson),
    notes: arr(o['notes'], 'notes').map(noteFromJson),
    source: str(o['source'], 'source') as ScoreSource,
  };
  if (o['timeSigs'] !== undefined) score.timeSigs = arr(o['timeSigs'], 'timeSigs').map(timeSigFromJson);
  if (o['rev'] !== undefined) score.rev = num(o['rev'], 'rev');
  return score;
}

function noteToJson(n: Note): NoteJson {
  return {
    id: n.id,
    partId: n.partId,
    staff: n.staff,
    voice: n.voice,
    pitchMidi: n.pitchMidi,
    spelling: { step: n.spelling.step, alter: n.spelling.alter, octave: n.spelling.octave },
    start: frac(n.start),
    duration: frac(n.duration),
    ...(n.grace ? { grace: { group: n.grace.group, index: n.grace.index } } : {}),
    ...(n.tuplet ? { tuplet: { actual: n.tuplet.actual, normal: n.tuplet.normal } } : {}),
    ...(n.hand ? { hand: n.hand } : {}),
    ...(n.stringOverride !== undefined ? { stringOverride: n.stringOverride } : {}),
    ...(n.scanBox ? { scanBox: { page: n.scanBox.page, bbox: [...n.scanBox.bbox] as [number, number, number, number] } } : {}),
    ...(n.lyric !== undefined ? { lyric: n.lyric } : {}),
  };
}

function noteFromJson(v: unknown, i: number): Note {
  const o = obj(v, `notes[${i}]`);
  const sp = obj(o['spelling'], `notes[${i}].spelling`);
  const note: Note = {
    id: str(o['id'], 'note.id'),
    partId: str(o['partId'], 'note.partId'),
    staff: str(o['staff'], 'note.staff') as Staff,
    voice: num(o['voice'], 'note.voice'),
    pitchMidi: num(o['pitchMidi'], 'note.pitchMidi'),
    spelling: { step: str(sp['step'], 'step') as Step, alter: num(sp['alter'], 'alter'), octave: num(sp['octave'], 'octave') },
    start: parseFrac(o['start']),
    duration: parseFrac(o['duration']),
  };
  if (o['grace'] !== undefined) {
    const g = obj(o['grace'], 'grace');
    note.grace = { group: str(g['group'], 'grace.group'), index: num(g['index'], 'grace.index') };
  }
  if (o['tuplet'] !== undefined) {
    const t = obj(o['tuplet'], 'tuplet');
    note.tuplet = { actual: num(t['actual'], 'tuplet.actual'), normal: num(t['normal'], 'tuplet.normal') };
  }
  if (o['hand'] !== undefined) note.hand = str(o['hand'], 'hand') as Hand;
  if (o['stringOverride'] !== undefined) note.stringOverride = str(o['stringOverride'], 'stringOverride');
  if (o['scanBox'] !== undefined) {
    const b = obj(o['scanBox'], 'scanBox');
    const bbox = arr(b['bbox'], 'scanBox.bbox').map((x) => num(x, 'bbox'));
    if (bbox.length !== 4) throw new Error('scanBox.bbox: потрібно 4 числа');
    note.scanBox = { page: num(b['page'], 'scanBox.page'), bbox: bbox as [number, number, number, number] };
  }
  if (o['lyric'] !== undefined) note.lyric = str(o['lyric'], 'lyric');
  return note;
}

function systemFromJson(v: unknown): System {
  const o = obj(v, 'system');
  return { index: num(o['index'], 'system.index'), page: num(o['page'], 'system.page'), start: parseFrac(o['start']), end: parseFrac(o['end']) };
}

function partFromJson(v: unknown): Part {
  const o = obj(v, 'part');
  return { id: str(o['id'], 'part.id'), ...(o['name'] !== undefined ? { name: str(o['name'], 'part.name') } : {}), role: str(o['role'], 'part.role') as PartRole };
}

function timeSigFromJson(v: unknown): TimeSig {
  const o = obj(v, 'timeSig');
  return { start: parseFrac(o['start']), beats: num(o['beats'], 'beats'), beatType: num(o['beatType'], 'beatType') };
}

const frac = (f: Fraction): string => Fraction.toString(f);

function parseFrac(v: unknown): Fraction {
  const m = typeof v === 'string' ? /^(-?\d+)(?:\/(\d+))?$/.exec(v) : null;
  if (!m) throw new Error(`неправильний дріб: ${JSON.stringify(v)}`);
  const n = Number(m[1]);
  const d = m[2] === undefined ? 1 : Number(m[2]);
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) throw new Error(`дріб завеликий: ${v}`);
  return Fraction.of(n, d);
}

function obj(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new Error(`${what}: очікувався об'єкт`);
  return v as Record<string, unknown>;
}

function arr(v: unknown, what: string): unknown[] {
  if (!Array.isArray(v)) throw new Error(`${what}: очікувався масив`);
  return v;
}

function str(v: unknown, what: string): string {
  if (typeof v !== 'string') throw new Error(`${what}: очікувався рядок`);
  return v;
}

function num(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what}: очікувалось число`);
  return v;
}
