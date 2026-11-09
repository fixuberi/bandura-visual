import { Fraction } from '../model/fraction';
import type { Hand, Note, Part, Score, System, TimeSig } from '../model/score';
import { TYPE_QUARTERS } from './read';

/**
 * Score → MusicXML 4.0 partwise. Re-imports to the same Score (round trip) and opens in MuseScore.
 *
 * Bars: one measure per system unless the Score has time signatures (then their bars, also split at systems).
 * Notes crossing a bar are split and tied (import merges them back). Bandura parts get 2 staves (treble/bass).
 * Hands: `<words>` «пр.р.» / «л.р.» on the staff whenever the hand changes there (O5, O15).
 */
export function writeMusicXml(score: Score): string {
  const end = score.notes.reduce(
    (e, n) => Fraction.max(e, Fraction.add(n.start, n.duration)),
    score.systems.reduce((e, s) => Fraction.max(e, s.end), Fraction.ZERO),
  );
  const bars = barLines(score, end);
  const all = [...bars, ...score.notes.flatMap((n) => [n.start, n.duration])];
  const divisions = all.reduce((l, f) => Fraction.lcm(l, f.d), 1);
  const dur = (f: Fraction) => Math.round(Fraction.toNumber(f) * divisions);
  const ctx: Ctx = { score, bars, end, divisions, dur };

  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    `  <work><work-title>${esc(score.title)}</work-title></work>`,
    '  <part-list>',
    ...score.parts.map(
      (p) => `    <score-part id="${esc(p.id)}"><part-name>${esc(p.name ?? p.id)}</part-name></score-part>`,
    ),
    '  </part-list>',
  ];
  score.parts.forEach((p, i) => out.push(...writePart(ctx, p, i === 0)));
  out.push('</score-partwise>', '');
  return out.join('\n');
}

interface Ctx {
  score: Score;
  bars: Fraction[];
  end: Fraction;
  divisions: number;
  dur: (f: Fraction) => number;
}

/** Fragment of a note inside one measure. */
interface Frag {
  note: Note;
  start: Fraction;
  duration: Fraction;
  first: boolean;
  last: boolean;
}

interface Item {
  start: Fraction;
  end: Fraction;
  staffNo: number;
  voice: number;
  grace: boolean;
  frags: Frag[];
}

const key = (f: Fraction) => Fraction.toString(f);

function barLines(score: Score, end: Fraction): Fraction[] {
  const set = new Map<string, Fraction>([[key(Fraction.ZERO), Fraction.ZERO]]);
  const add = (f: Fraction) => Fraction.cmp(f, end) <= 0 && set.set(key(f), f);
  score.systems.forEach((s) => add(s.start));
  const sigs = score.timeSigs ?? [];
  sigs.forEach((ts, i) => {
    const to = sigs[i + 1]?.start ?? end;
    const len = Fraction.of(ts.beats * 4, ts.beatType);
    for (let t = ts.start; Fraction.cmp(t, to) < 0; t = Fraction.add(t, len)) add(t);
  });
  add(end);
  return [...set.values()].sort(Fraction.cmp);
}

function writePart(ctx: Ctx, part: Part, withTempo: boolean): string[] {
  const { score, bars, dur } = ctx;
  const isVoice = part.role === 'voice';
  const staffNo = (n: Note) => (isVoice || n.staff === 'treble' ? 1 : 2);
  const notes = score.notes.filter((n) => n.partId === part.id);
  const maxVoice = Math.max(1, ...notes.map((n) => n.voice));
  const marks = handMarks(notes, staffNo);
  const out = [`  <part id="${esc(part.id)}">`];
  const measureCount = Math.max(1, bars.length - 1);
  let needLyric = isVoice && !notes.some((n) => n.lyric);

  for (let k = 0; k < measureCount; k++) {
    const a = bars[k];
    const b = bars[k + 1] ?? a;
    const isLast = k === measureCount - 1;
    const inside = (t: Fraction) => Fraction.cmp(t, a) >= 0 && (Fraction.cmp(t, b) < 0 || (isLast && Fraction.eq(t, b)));
    out.push(`    <measure number="${k + 1}">`);

    const sys = systemAt(score.systems, a);
    if (k > 0 && sys) {
      const prev = score.systems[sys.index - 1];
      out.push(prev && prev.page !== sys.page ? '      <print new-page="yes"/>' : '      <print new-system="yes"/>');
    }
    const ts = (score.timeSigs ?? []).find((t) => Fraction.eq(t.start, a));
    if (k === 0) {
      out.push(
        '      <attributes>',
        `        <divisions>${ctx.divisions}</divisions>`,
        '        <key><fifths>0</fifths></key>',
        ...(ts ? [timeXml(ts)] : []),
        ...(isVoice
          ? ['        <clef><sign>G</sign><line>2</line></clef>']
          : [
              '        <staves>2</staves>',
              '        <clef number="1"><sign>G</sign><line>2</line></clef>',
              '        <clef number="2"><sign>F</sign><line>4</line></clef>',
            ]),
        '      </attributes>',
      );
    } else if (ts) {
      out.push('      <attributes>', timeXml(ts), '      </attributes>');
    }
    if (k === 0 && withTempo) {
      const bpm = score.tempoBpm;
      out.push(
        '      <direction placement="above"><direction-type><metronome>' +
          `<beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type>` +
          `<sound tempo="${bpm}"/></direction>`,
      );
    }

    // Hand words, positioned with <forward>, then back to the bar start.
    let cur = a;
    for (const m of marks.filter((m) => inside(m.at))) {
      if (Fraction.cmp(m.at, cur) > 0) out.push(`      <forward><duration>${dur(Fraction.sub(m.at, cur))}</duration></forward>`);
      cur = Fraction.max(cur, m.at);
      out.push(
        '      <direction placement="above"><direction-type>' +
          `<words>${m.hand === 'R' ? 'пр.р.' : 'л.р.'}</words></direction-type><staff>${m.staffNo}</staff></direction>`,
      );
    }
    if (Fraction.cmp(cur, a) > 0) out.push(`      <backup><duration>${dur(Fraction.sub(cur, a))}</duration></backup>`);

    // Voices: chords and grace groups packed into non-overlapping lanes per (staff, voice).
    const lanes = buildLanes(notes, a, b, inside, staffNo, maxVoice);
    if (!lanes.length && Fraction.cmp(b, a) > 0) out.push(restXml(dur(Fraction.sub(b, a)), 1, 1, Fraction.sub(b, a)));
    lanes.forEach((lane, li) => {
      let t = a;
      for (const it of lane.items) {
        if (Fraction.cmp(it.start, t) > 0) out.push(restXml(dur(Fraction.sub(it.start, t)), lane.voice, it.staffNo, Fraction.sub(it.start, t)));
        it.frags.forEach((f, fi) => {
          const chord = it.grace ? fi > 0 && f.note.grace!.index === it.frags[fi - 1].note.grace!.index : fi > 0;
          out.push(noteXml(f, lane.voice, it.staffNo, chord, it.grace, dur, needLyric));
          needLyric = false;
        });
        t = Fraction.max(t, it.end);
      }
      if (li === 0 && Fraction.cmp(t, b) < 0) {
        out.push(restXml(dur(Fraction.sub(b, t)), lane.voice, lane.items[0].staffNo, Fraction.sub(b, t)));
        t = b;
      }
      if (li < lanes.length - 1 && Fraction.cmp(t, a) > 0) out.push(`      <backup><duration>${dur(Fraction.sub(t, a))}</duration></backup>`);
    });
    out.push('    </measure>');
  }
  out.push('  </part>');
  return out;
}

function systemAt(systems: System[], t: Fraction) {
  return systems.find((s) => Fraction.eq(s.start, t));
}

function handMarks(notes: Note[], staffNo: (n: Note) => number) {
  const marks: { staffNo: number; at: Fraction; hand: Hand }[] = [];
  const current = new Map<number, Hand>();
  for (const n of [...notes].sort((x, y) => Fraction.cmp(x.start, y.start))) {
    const s = staffNo(n);
    if (n.hand && current.get(s) !== n.hand) {
      current.set(s, n.hand);
      marks.push({ staffNo: s, at: n.start, hand: n.hand });
    }
  }
  return marks.sort((x, y) => Fraction.cmp(x.at, y.at));
}

function buildLanes(
  notes: Note[],
  a: Fraction,
  b: Fraction,
  inside: (t: Fraction) => boolean,
  staffNo: (n: Note) => number,
  maxVoice: number,
) {
  const items = new Map<string, Item>();
  for (const n of notes) {
    if (n.grace) {
      if (!inside(n.start)) continue;
      const k = `g|${n.grace.group}`;
      const it = items.get(k) ?? { start: n.start, end: n.start, staffNo: staffNo(n), voice: n.voice, grace: true, frags: [] };
      it.frags.push({ note: n, start: n.start, duration: Fraction.ZERO, first: true, last: true });
      items.set(k, it);
      continue;
    }
    const nEnd = Fraction.add(n.start, n.duration);
    const s = Fraction.max(n.start, a);
    const e = Fraction.min(nEnd, b);
    if (Fraction.cmp(s, e) >= 0 && !(Fraction.eq(n.duration, Fraction.ZERO) && inside(n.start))) continue;
    const frag: Frag = {
      note: n,
      start: s,
      duration: Fraction.sub(e, s),
      first: Fraction.eq(s, n.start),
      last: Fraction.eq(e, nEnd),
    };
    const k = `c|${staffNo(n)}|${n.voice}|${key(s)}|${key(frag.duration)}`;
    const it = items.get(k) ?? { start: s, end: e, staffNo: staffNo(n), voice: n.voice, grace: false, frags: [] };
    it.frags.push(frag);
    items.set(k, it);
  }
  for (const it of items.values()) {
    it.frags.sort((x, y) =>
      it.grace ? x.note.grace!.index - y.note.grace!.index || x.note.pitchMidi - y.note.pitchMidi : x.note.pitchMidi - y.note.pitchMidi,
    );
  }

  const sorted = [...items.values()].sort(
    (x, y) => x.staffNo - y.staffNo || x.voice - y.voice || Fraction.cmp(x.start, y.start) || Number(y.grace) - Number(x.grace),
  );
  const lanes: { voice: number; staffNo: number; cursor: Fraction; items: Item[] }[] = [];
  let spare = maxVoice;
  let group = '';
  let groupLanes: typeof lanes = [];
  for (const it of sorted) {
    const g = `${it.staffNo}|${it.voice}`;
    if (g !== group) {
      group = g;
      groupLanes = [];
    }
    let lane = groupLanes.find((l) => Fraction.cmp(l.cursor, it.start) <= 0);
    if (!lane) {
      lane = { voice: groupLanes.length ? ++spare : it.voice, staffNo: it.staffNo, cursor: a, items: [] };
      groupLanes.push(lane);
      lanes.push(lane);
    }
    lane.items.push(it);
    lane.cursor = Fraction.max(lane.cursor, it.end);
  }
  return lanes;
}

function typeXml(duration: Fraction, tuplet?: Note['tuplet']): string {
  const nominal = tuplet ? Fraction.mul(duration, Fraction.of(tuplet.actual, tuplet.normal)) : duration;
  for (const [name, q] of Object.entries(TYPE_QUARTERS)) {
    for (let dots = 0; dots <= 3; dots++) {
      if (Fraction.eq(Fraction.mul(q, Fraction.of(2 ** (dots + 1) - 1, 2 ** dots)), nominal)) {
        return `<type>${name}</type>${'<dot/>'.repeat(dots)}`;
      }
    }
  }
  return '';
}

function noteXml(
  f: Frag,
  voice: number,
  staffNo: number,
  chord: boolean,
  grace: boolean,
  dur: (f: Fraction) => number,
  forceLyric: boolean,
): string {
  const n = f.note;
  const { step, alter, octave } = n.spelling;
  const tm = n.tuplet
    ? `<time-modification><actual-notes>${n.tuplet.actual}</actual-notes><normal-notes>${n.tuplet.normal}</normal-notes></time-modification>`
    : '';
  const tieStop = !f.first;
  const tieStart = !f.last;
  const ties = (tieStop ? '<tie type="stop"/>' : '') + (tieStart ? '<tie type="start"/>' : '');
  const tied = (tieStop ? '<tied type="stop"/>' : '') + (tieStart ? '<tied type="start"/>' : '');
  const lyric = f.first && (n.lyric || forceLyric) ? `<lyric><text>${esc(n.lyric ?? '')}</text></lyric>` : '';
  return (
    '      <note>' +
    (grace ? '<grace/>' : '') +
    (chord ? '<chord/>' : '') +
    `<pitch><step>${step}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>` +
    (grace ? '' : `<duration>${dur(f.duration)}</duration>`) +
    ties +
    `<voice>${voice}</voice>` +
    (grace ? '<type>16th</type>' : typeXml(f.duration, n.tuplet)) +
    tm +
    `<staff>${staffNo}</staff>` +
    (tied ? `<notations>${tied}</notations>` : '') +
    lyric +
    '</note>'
  );
}

function restXml(d: number, voice: number, staffNo: number, duration: Fraction): string {
  return `      <note><rest/><duration>${d}</duration><voice>${voice}</voice>${typeXml(duration)}<staff>${staffNo}</staff></note>`;
}

function timeXml(ts: TimeSig): string {
  return `        <time><beats>${ts.beats}</beats><beat-type>${ts.beatType}</beat-type></time>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => `&${({ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": 'apos' })[c]};`);
}
