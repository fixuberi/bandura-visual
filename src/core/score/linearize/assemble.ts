import { Fraction } from '../model/fraction';
import { DEFAULT_TEMPO, newId, type Note, type Part, type Score, type System, type TimeSig } from '../model/score';
import type { RawNote, RawScore } from '../musicxml/read';
import { expandRepeats } from './repeats';
import { mergeTies } from './ties';

/** Played note before ids: still knows its staff number (for ordering) and tie flags. */
type Placed = RawNote & { partId: string; graceId?: string };

/**
 * Raw written measures → linear Score:
 * expand repeats → place measures on one time axis (measure length = longest part) →
 * systems from layout → merge ties → ids.
 */
export function assembleScore(raw: RawScore): Score {
  const count = Math.max(0, ...raw.parts.map((p) => p.measures.length));
  const first = raw.parts[0]?.measures ?? [];
  const at = (i: number) => raw.parts.map((p) => p.measures[i]).filter((m) => !!m);

  const order = expandRepeats(
    Array.from({ length: count }, (_, i) => first[i] ?? { forwardRepeat: false, endingStop: false }),
  );
  const lengths = Array.from({ length: count }, (_, i) =>
    at(i).reduce((len, m) => Fraction.max(len, m.length), Fraction.ZERO),
  );

  // Layout: which written line / page each measure sits on.
  const lineOf: number[] = [];
  const pageOf: number[] = [];
  for (let i = 0, line = 0, page = 1; i < count; i++) {
    const ms = at(i);
    if (i > 0 && ms.some((m) => m.newPage)) page++;
    if (i > 0 && ms.some((m) => m.newSystem || m.newPage)) line++;
    lineOf.push(line);
    pageOf.push(page);
  }

  const offsets: Fraction[] = [];
  let end = Fraction.ZERO;
  for (const m of order) {
    offsets.push(end);
    end = Fraction.add(end, lengths[m]);
  }

  const systems: System[] = [];
  order.forEach((m, pos) => {
    const prev = order[pos - 1];
    if (pos === 0 || lineOf[m] !== lineOf[prev] || m !== prev + 1) {
      systems.push({ index: systems.length, page: pageOf[m], start: offsets[pos], end });
    }
  });
  systems.forEach((s, i) => (s.end = systems[i + 1]?.start ?? end));
  if (!systems.length) systems.push({ index: 0, page: 1, start: Fraction.ZERO, end });

  const timeSigs: TimeSig[] = [];
  order.forEach((m, pos) => {
    const ts = at(m).find((x) => x.timeSig)?.timeSig;
    const last = timeSigs[timeSigs.length - 1];
    if (ts && (!last || last.beats !== ts.beats || last.beatType !== ts.beatType)) {
      timeSigs.push({ start: Fraction.add(offsets[pos], ts.at), beats: ts.beats, beatType: ts.beatType });
    }
  });

  const parts: Part[] = raw.parts.map((p) => ({
    id: p.id,
    ...(p.name ? { name: p.name } : {}),
    role: p.hasLyrics ? 'voice' : 'bandura',
  }));

  let graceSeq = 0;
  const placed: Placed[] = [];
  for (const p of raw.parts) {
    const own: Placed[] = [];
    order.forEach((m, pos) => {
      const meas = p.measures[m];
      if (!meas) return;
      const groups = new Map<number, string>();
      for (const n of meas.notes) {
        let graceId: string | undefined;
        if (n.grace) {
          if (!groups.has(n.grace.group)) groups.set(n.grace.group, `g${++graceSeq}`);
          graceId = groups.get(n.grace.group);
        }
        own.push({ ...n, partId: p.id, start: Fraction.add(offsets[pos], n.start), graceId });
      }
    });
    placed.push(...mergeTies(own));
  }

  const partIndex = new Map(parts.map((p, i) => [p.id, i]));
  placed.sort(
    (a, b) =>
      Fraction.cmp(a.start, b.start) ||
      partIndex.get(a.partId)! - partIndex.get(b.partId)! ||
      Number(!a.grace) - Number(!b.grace) ||
      (a.grace?.index ?? 0) - (b.grace?.index ?? 0) ||
      a.staffNo - b.staffNo ||
      a.pitchMidi - b.pitchMidi,
  );

  const notes: Note[] = placed.map((n, i) => ({
    id: `n${i + 1}`,
    partId: n.partId,
    staff: n.staff,
    voice: n.voice,
    pitchMidi: n.pitchMidi,
    spelling: n.spelling,
    start: n.start,
    duration: n.duration,
    ...(n.graceId ? { grace: { group: n.graceId, index: n.grace!.index } } : {}),
    ...(n.tuplet ? { tuplet: n.tuplet } : {}),
    ...(n.lyric ? { lyric: n.lyric } : {}),
    ...(n.scanBox ? { scanBox: n.scanBox } : {}),
  }));

  return {
    id: newId(),
    title: raw.title,
    tempoBpm: raw.tempoBpm ?? DEFAULT_TEMPO,
    ...(timeSigs.length ? { timeSigs } : {}),
    systems,
    parts,
    notes,
    source: 'musicxml',
  };
}
