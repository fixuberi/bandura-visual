import { Fraction } from '../model/fraction';
import type { Hand, Spelling, Staff, Step } from '../model/score';

/**
 * MusicXML (partwise) → raw measures in document order, times local to each measure.
 * No repeats, ties or ids here: `score/index.ts` linearises this.
 */

export interface RawNote {
  staffNo: number;
  staff: Staff;
  voice: number;
  pitchMidi: number;
  spelling: Spelling;
  start: Fraction;
  duration: Fraction;
  /** Local to the measure; turned into a unique group id per played measure. */
  grace?: { group: number; index: number };
  tieStart: boolean;
  tieStop: boolean;
  tuplet?: { actual: number; normal: number };
  lyric?: string;
  /** Notehead on the scan (from SCAN_BOX_ATTR, OMR input only). */
  scanBox?: { page: number; bbox: [number, number, number, number] };
}

export interface RawHandMark {
  staffNo: number;
  at: Fraction;
  hand: Hand;
}

export interface RawMeasure {
  length: Fraction;
  notes: RawNote[];
  hands: RawHandMark[];
  timeSig?: { at: Fraction; beats: number; beatType: number };
  newSystem: boolean;
  newPage: boolean;
  forwardRepeat: boolean;
  /** `times` of a backward repeat on this measure. */
  backwardRepeat?: number;
  /** Volta numbers when this measure lies inside an ending. */
  ending?: number[];
  /** This measure closes its ending. */
  endingStop: boolean;
}

export interface RawPart {
  id: string;
  name?: string;
  hasLyrics: boolean;
  measures: RawMeasure[];
}

export interface RawScore {
  title: string;
  tempoBpm?: number;
  parts: RawPart[];
}

/**
 * Not MusicXML: core/recognition marks a recognized note with its notehead on the scan,
 * `<note bv-scan-box="page x y w h">` (page 1-based, pixels of the stored page image). Other readers ignore it.
 */
export const SCAN_BOX_ATTR = 'bv-scan-box';

const STEP_SEMITONES: Record<Step, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Note type → quarters. */
export const TYPE_QUARTERS: Record<string, Fraction> = {
  maxima: Fraction.of(32),
  long: Fraction.of(16),
  breve: Fraction.of(8),
  whole: Fraction.of(4),
  half: Fraction.of(2),
  quarter: Fraction.of(1),
  eighth: Fraction.of(1, 2),
  '16th': Fraction.of(1, 4),
  '32nd': Fraction.of(1, 8),
  '64th': Fraction.of(1, 16),
  '128th': Fraction.of(1, 32),
  '256th': Fraction.of(1, 64),
};

const HAND_WORDS: [RegExp, Hand][] = [
  [/^пр\.?р\.?$/, 'R'],
  [/^л\.?р\.?$/, 'L'],
];

export function handFromWords(text: string): Hand | undefined {
  const t = text.toLowerCase().replace(/\s+/g, '');
  return HAND_WORDS.find(([re]) => re.test(t))?.[1];
}

const kids = (el: Element, tag?: string) =>
  Array.from(el.children).filter((c) => !tag || c.tagName === tag);
const kid = (el: Element | undefined, tag: string) => (el ? kids(el, tag)[0] : undefined);
const text = (el: Element | undefined, tag: string) => kid(el, tag)?.textContent?.trim();
const num = (el: Element | undefined, tag: string) => {
  const t = text(el, tag);
  return t === undefined || t === '' ? undefined : Number(t);
};

export function readMusicXml(xml: string): RawScore {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('MusicXML: invalid XML');
  const root = doc.documentElement;
  if (root.tagName === 'score-timewise') throw new Error('MusicXML: timewise is not supported');
  if (root.tagName !== 'score-partwise') throw new Error(`MusicXML: unexpected root <${root.tagName}>`);

  const names = new Map<string, string | undefined>();
  for (const sp of root.getElementsByTagName('score-part')) {
    names.set(sp.getAttribute('id') ?? '', text(sp, 'part-name'));
  }

  const out: RawScore = {
    title: text(kid(root, 'work'), 'work-title') ?? text(root, 'movement-title') ?? '',
    parts: [],
  };
  for (const partEl of kids(root, 'part')) {
    const id = partEl.getAttribute('id') ?? `P${out.parts.length + 1}`;
    const part = readPart(partEl, (bpm) => (out.tempoBpm ??= bpm));
    out.parts.push({ id, name: names.get(id) || undefined, ...part });
  }
  return out;
}

function readPart(partEl: Element, onTempo: (bpm: number) => void) {
  let divisions = 1;
  const clefs = new Map<number, Staff>();
  let ending: number[] | undefined;
  let hasLyrics = false;
  const measures: RawMeasure[] = [];

  for (const mEl of kids(partEl, 'measure')) {
    const m: RawMeasure = {
      length: Fraction.ZERO,
      notes: [],
      hands: [],
      newSystem: false,
      newPage: false,
      forwardRepeat: false,
      ending,
      endingStop: false,
    };
    let cursor = Fraction.ZERO;
    let lastStart = Fraction.ZERO;
    let graceGroup = 0;
    /** Graces waiting for their main note, per staff+voice. */
    const pending = new Map<string, RawNote[]>();
    const advance = (d: Fraction) => {
      cursor = Fraction.add(cursor, d);
      m.length = Fraction.max(m.length, cursor);
    };
    const flushGraces = (key: string, at: Fraction) => {
      for (const g of pending.get(key) ?? []) g.start = at;
      pending.delete(key);
    };

    for (const el of kids(mEl)) {
      switch (el.tagName) {
        case 'attributes': {
          divisions = num(el, 'divisions') ?? divisions;
          const time = kid(el, 'time');
          const beats = text(time, 'beats');
          const beatType = num(time, 'beat-type');
          if (beats && beatType) {
            const b = beats.split('+').reduce((s, x) => s + Number(x), 0);
            m.timeSig = { at: cursor, beats: b, beatType };
          }
          for (const c of kids(el, 'clef')) {
            const n = Number(c.getAttribute('number') ?? 1);
            clefs.set(n, text(c, 'sign') === 'F' ? 'bass' : 'treble');
          }
          break;
        }
        case 'print':
          if (el.getAttribute('new-page') === 'yes') m.newPage = m.newSystem = true;
          if (el.getAttribute('new-system') === 'yes') m.newSystem = true;
          break;
        case 'sound':
          readTempo(el, undefined, onTempo);
          break;
        case 'direction': {
          readTempo(kid(el, 'sound'), el, onTempo);
          const staffNo = num(el, 'staff') ?? 1;
          for (const w of el.getElementsByTagName('words')) {
            const hand = handFromWords(w.textContent ?? '');
            if (hand) m.hands.push({ staffNo, at: cursor, hand });
          }
          break;
        }
        case 'backup':
          cursor = Fraction.sub(cursor, Fraction.of(Math.round(num(el, 'duration') ?? 0), divisions));
          break;
        case 'forward':
          advance(Fraction.of(Math.round(num(el, 'duration') ?? 0), divisions));
          break;
        case 'barline': {
          const rep = kid(el, 'repeat');
          if (rep?.getAttribute('direction') === 'forward') m.forwardRepeat = true;
          const end = kid(el, 'ending');
          const endType = end?.getAttribute('type');
          if (endType === 'start') {
            ending = (end!.getAttribute('number') ?? '1')
              .split(/[,\s]+/)
              .filter(Boolean)
              .map(Number);
            m.ending = ending;
          }
          if (rep?.getAttribute('direction') === 'backward') {
            const times = rep.getAttribute('times');
            m.backwardRepeat = times
              ? Number(times)
              : Math.max(2, ...(m.ending ?? []).map((x) => x + 1));
          }
          if (endType === 'stop' || endType === 'discontinue') {
            m.endingStop = true;
            ending = undefined;
          }
          break;
        }
        case 'note': {
          const isGrace = !!kid(el, 'grace');
          const isChord = !!kid(el, 'chord');
          const staffNo = num(el, 'staff') ?? 1;
          const voice = num(el, 'voice') ?? 1;
          const key = `${staffNo}:${voice}`;
          const duration = isGrace ? Fraction.ZERO : noteDuration(el, divisions);
          const start = isChord ? lastStart : cursor;
          if (!isChord && !isGrace) {
            flushGraces(key, cursor);
            lastStart = cursor;
            advance(duration);
          }
          if (kid(el, 'lyric')) hasLyrics = true;

          const pitch = kid(el, 'pitch');
          if (!pitch || kid(el, 'cue')) break; // rest, unpitched, cue

          const step = (text(pitch, 'step') ?? 'C') as Step;
          const alter = Math.round(num(pitch, 'alter') ?? 0);
          const octave = num(pitch, 'octave') ?? 4;
          const ties = kids(el, 'tie').map((t) => t.getAttribute('type'));
          const tied = Array.from(el.getElementsByTagName('tied')).map((t) => t.getAttribute('type'));
          const all = [...ties, ...tied];
          const tm = kid(el, 'time-modification');
          const actual = num(tm, 'actual-notes');
          const normal = num(tm, 'normal-notes');
          const note: RawNote = {
            staffNo,
            staff: clefs.get(staffNo) ?? (staffNo === 1 ? 'treble' : 'bass'),
            voice,
            pitchMidi: (octave + 1) * 12 + STEP_SEMITONES[step] + alter,
            spelling: { step, alter, octave },
            start,
            duration,
            tieStart: all.includes('start'),
            tieStop: all.includes('stop'),
            tuplet: actual && normal && actual !== normal ? { actual, normal } : undefined,
            lyric: text(kid(el, 'lyric'), 'text') || undefined,
          };
          const box = readScanBox(el.getAttribute(SCAN_BOX_ATTR));
          if (box) note.scanBox = box;

          if (isGrace) {
            const list = pending.get(key) ?? [];
            const prev = list[list.length - 1];
            if (!list.length) graceGroup++;
            note.grace = { group: graceGroup, index: prev ? prev.grace!.index + (isChord ? 0 : 1) : 0 };
            list.push(note);
            pending.set(key, list);
          }
          m.notes.push(note);
          break;
        }
      }
    }
    for (const key of [...pending.keys()]) flushGraces(key, cursor);
    measures.push(m);
  }
  return { hasLyrics, measures };
}

/** Exact duration: from <type>/<dot>/<time-modification> when it agrees with <duration> (tuplets with coarse divisions). */
function noteDuration(el: Element, divisions: number): Fraction {
  const durDiv = num(el, 'duration');
  const byDiv = durDiv === undefined ? undefined : Fraction.of(Math.round(durDiv), divisions);
  const base = TYPE_QUARTERS[text(el, 'type') ?? ''];
  if (!base) return byDiv ?? Fraction.ZERO;
  const dots = kids(el, 'dot').length;
  let byType = Fraction.mul(base, Fraction.of(2 ** (dots + 1) - 1, 2 ** dots));
  const tm = kid(el, 'time-modification');
  const actual = num(tm, 'actual-notes');
  const normal = num(tm, 'normal-notes');
  if (actual && normal) byType = Fraction.mul(byType, Fraction.of(normal, actual));
  if (!byDiv) return byType;
  const err = Math.abs(Fraction.toNumber(Fraction.sub(byType, byDiv)));
  return err <= 1 / divisions ? byType : byDiv;
}

function readScanBox(v: string | null): RawNote['scanBox'] {
  const n = (v ?? '').trim().split(/\s+/).map(Number);
  if (n.length !== 5 || n.some((x) => !Number.isFinite(x)) || n[3] <= 0 || n[4] <= 0) return undefined;
  return { page: n[0], bbox: [n[1], n[2], n[3], n[4]] };
}

function readTempo(sound: Element | undefined, direction: Element | undefined, onTempo: (bpm: number) => void) {
  const t = Number(sound?.getAttribute('tempo'));
  if (t > 0) return onTempo(t);
  const met = direction?.getElementsByTagName('metronome')[0];
  const perMinute = parseFloat((text(met, 'per-minute') ?? '').replace(/[^\d.]/g, ''));
  const unit = TYPE_QUARTERS[text(met, 'beat-unit') ?? ''];
  if (!met || !unit || !(perMinute > 0)) return;
  const dots = kids(met, 'beat-unit-dot').length;
  const unitQ = Fraction.toNumber(unit) * (2 - 1 / 2 ** dots);
  onTempo(perMinute * unitQ);
}
