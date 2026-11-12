import { fixture } from '../../fixtures/load';
import { Fraction, importMusicXml, scoreFromJson, scoreToJson, type Note } from '../../score';
import { scoreFromScan } from '../index';
import { readOmrSheet } from './index';
import { matchHeads } from './match-heads';
import type { NotePlace } from './note-layout';

const xml = (n: number) => fixture(`omr/audiveris/p${n}.musicxml`);
const sheet = (n: number) => fixture(`omr/audiveris/p${n}.sheet.xml`);
const pageWithBoxes = (n: number) => ({ parts: [xml(n)], omrSheet: sheet(n) });

describe('readOmrSheet (аркуш проєкту Audiveris)', () => {
  const s = readOmrSheet(sheet(1));

  it('розмір, інтерлінія, системи -> партії -> стани', () => {
    expect([s.width, s.height, s.interline]).toEqual([2380, 3590, 21]);
    expect(s.systems).toHaveLength(4);
    expect(s.systems[0].parts.map((p) => p.id)).toEqual([2, 3]); // сист. 1 без голосу
    expect(s.systems[1].parts.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(s.systems.flatMap((x) => x.parts.flatMap((p) => p.staves.map((st) => st.id)))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('голівки з межами й позицією на стані', () => {
    const heads = s.systems.flatMap((x) => x.parts.flatMap((p) => p.staves.flatMap((st) => st.heads)));
    expect(heads).toHaveLength(260);
    expect(heads[0]).toEqual({ pitch: -2, x: 394, y: 703, w: 29, h: 24 });
  });

  it('не аркуш - помилка', () => {
    expect(() => readOmrSheet('<score-partwise/>')).toThrow();
  });
});

describe('scoreFromScan + .omr: рамки голівок (стор. 1-3 «Про Супруна»)', () => {
  const { score, report } = scoreFromScan([pageWithBoxes(1), pageWithBoxes(2), pageWithBoxes(3)]);
  const boxed = score.notes.filter((n) => n.scanBox);

  it('майже кожна нота бандури й голосу має рамку', () => {
    console.info(`omr рамки: ${report.boxedNotes} з ${report.notes}`);
    expect(report.boxedNotes).toBe(boxed.length);
    expect(boxed.length / score.notes.length).toBeGreaterThan(0.97);
    for (const role of ['bandura', 'voice'] as const) {
      const id = score.parts.find((p) => p.role === role)!.id;
      const notes = score.notes.filter((n) => n.partId === id);
      expect(notes.filter((n) => n.scanBox).length / notes.length).toBeGreaterThan(0.95);
    }
  });

  it('рамка - на сторінці своєї системи, у межах PNG, розміром із голівку', () => {
    for (const n of boxed) {
      const sys = score.systems.filter((s) => Fraction.cmp(s.start, n.start) <= 0).pop()!;
      const [x, y, w, h] = n.scanBox!.bbox;
      expect(n.scanBox!.page).toBe(sys.page);
      expect(x >= 0 && y >= 0 && x + w <= 2400 && y + h <= 3600).toBe(true);
      expect(w).toBeGreaterThan(15);
      expect(w).toBeLessThan(45);
      expect(h).toBeGreaterThan(15);
      expect(h).toBeLessThan(35);
    }
  });

  it('спільна рамка - лише в унісону двох голосів (одна голівка, два штилі)', () => {
    const byBox = new Map<string, Note[]>();
    for (const n of boxed) {
      const k = `${n.scanBox!.page}:${n.scanBox!.bbox.join(',')}`;
      byBox.set(k, [...(byBox.get(k) ?? []), n]);
    }
    const shared = [...byBox.values()].filter((ns) => ns.length > 1);
    expect(shared.length).toBeLessThan(10);
    for (const ns of shared) {
      expect(new Set(ns.map((n) => `${n.pitchMidi}@${Fraction.toString(n.start)}`)).size).toBe(1);
      expect(new Set(ns.map((n) => n.voice)).size).toBe(ns.length);
    }
  });

  it('у системі верхній стан бандури вище нижнього, голос - вище обох', () => {
    const voiceId = score.parts.find((p) => p.role === 'voice')!.id;
    for (const sys of score.systems) {
      const inSys = boxed.filter((n) => Fraction.cmp(n.start, sys.start) >= 0 && Fraction.cmp(n.start, sys.end) < 0);
      const ys = (f: (n: Note) => boolean) => inSys.filter(f).map((n) => n.scanBox!.bbox[1]);
      const voice = ys((n) => n.partId === voiceId);
      const treble = ys((n) => n.partId !== voiceId && n.staff === 'treble');
      const bass = ys((n) => n.partId !== voiceId && n.staff === 'bass');
      if (voice.length && treble.length) expect(Math.max(...voice)).toBeLessThan(Math.min(...treble) + 60);
      if (treble.length && bass.length) expect(median(treble)).toBeLessThan(median(bass));
    }
  });

  it('x рамок іде за часом у межах стану й системи (≥ 99% сусідніх пар)', () => {
    let pairs = 0;
    let reversed = 0;
    for (const sys of score.systems) {
      for (const staff of ['treble', 'bass'] as const) {
        const ns = boxed
          .filter((n) => n.staff === staff && !n.grace && n.partId === 'P1')
          .filter((n) => Fraction.cmp(n.start, sys.start) >= 0 && Fraction.cmp(n.start, sys.end) < 0)
          .sort((a, b) => Fraction.cmp(a.start, b.start));
        for (let i = 1; i < ns.length; i++) {
          if (Fraction.cmp(ns[i].start, ns[i - 1].start) <= 0) continue;
          pairs++;
          if (ns[i].scanBox!.bbox[0] < ns[i - 1].scanBox!.bbox[0] - 10) reversed++; // ритм Audiveris не сходиться
        }
      }
    }
    expect(pairs).toBeGreaterThan(300);
    expect(reversed / pairs).toBeLessThan(0.01);
  });

  it('стор. 1, сист. 2: перша нота верхнього стану бандури - під default-x (64 + 67 десятих = 275 px)', () => {
    const s2 = score.systems[1];
    const first = boxed
      .filter((n) => n.partId === 'P1' && n.staff === 'treble' && Fraction.eq(n.start, s2.start))
      .sort((a, b) => a.scanBox!.bbox[0] - b.scanBox!.bbox[0])[0];
    expect(Math.abs(first.scanBox!.bbox[0] - 275)).toBeLessThan(8);
  });

  it('рамки переживають Score JSON', () => {
    const again = scoreFromJson(JSON.parse(JSON.stringify(scoreToJson(score))));
    expect(again.notes.map((n) => n.scanBox ?? null)).toEqual(score.notes.map((n) => n.scanBox ?? null));
  });

  it('без .omr - рамок немає, решта та сама', () => {
    const plain = scoreFromScan([xml(1), xml(2), xml(3)]);
    expect(plain.report.boxedNotes).toBe(0);
    expect(plain.score.notes.map((n) => `${n.id} ${n.pitchMidi} ${Fraction.toString(n.start)}`)).toEqual(
      score.notes.map((n) => `${n.id} ${n.pitchMidi} ${Fraction.toString(n.start)}`),
    );
  });

  it('PNG іншого розміру - рамки масштабуються', () => {
    const half = scoreFromScan([{ ...pageWithBoxes(1), image: { width: 1190, height: 1795 } }]).score;
    const full = scoreFromScan([pageWithBoxes(1)]).score;
    const a = full.notes.find((n) => n.scanBox)!;
    const b = half.notes.find((n) => n.id === a.id)!;
    expect(b.scanBox!.bbox.map((v) => Math.round(v))).toEqual(a.scanBox!.bbox.map((v) => Math.round(v / 2)));
  });
});

describe('matchHeads', () => {
  const doc = new DOMParser().parseFromString('<a><n/><n/><n/></a>', 'application/xml');
  const [e1, e2, e3] = Array.from(doc.getElementsByTagName('n'));
  const head = (pitch: number, x: number) => ({ pitch, x, y: 0, w: 28, h: 24 });
  const sheet = {
    width: 1000,
    height: 1000,
    interline: 20,
    systems: [{ parts: [{ id: 1, staves: [{ id: 1, heads: [head(0, 100), head(0, 130), head(-7, 300)] }] }] }],
  };
  const place = (el: Element, x: number, position: number): NotePlace => ({ el, system: 0, part: 1, staffNo: 1, x, position });

  it('та сама позиція, найближчий x, одна голівка - одній ноті', () => {
    const m = matchHeads(sheet, [place(e1, 128, 0), place(e2, 104, 0)], 0);
    expect(m.get(e1)!.x).toBe(130);
    expect(m.get(e2)!.x).toBe(100);
  });

  it('за межею 2 інтерліній - без голівки; октава (8va) - запасний варіант', () => {
    const m = matchHeads(sheet, [place(e1, 200, 0), place(e3, 305, 0)], 0);
    expect(m.has(e1)).toBe(false);
    expect(m.get(e3)!.x).toBe(300);
  });

  it('інша система чи партія - нічого', () => {
    expect(matchHeads(sheet, [{ ...place(e1, 100, 0), part: 2 }], 0).size).toBe(0);
    expect(matchHeads(sheet, [place(e1, 100, 0)], 1).size).toBe(0);
  });
});

describe('Note.scanBox у MusicXML', () => {
  it('атрибут bv-scan-box читається; некоректний - ігнорується', () => {
    const doc = `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>x</part-name></score-part></part-list>
      <part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes>
      <note bv-scan-box="2 10 20 28 24"><pitch><step>C</step><octave>5</octave></pitch><duration>1</duration></note>
      <note bv-scan-box="2 10 20 0 24"><pitch><step>D</step><octave>5</octave></pitch><duration>1</duration></note>
      </measure></part></score-partwise>`;
    const s = importMusicXml(doc);
    expect(s.notes[0].scanBox).toEqual({ page: 2, bbox: [10, 20, 28, 24] });
    expect(s.notes[1].scanBox).toBeUndefined();
  });
});

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
