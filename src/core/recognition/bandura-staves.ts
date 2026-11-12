/**
 * Вихід Audiveris (MusicXML, як є) -> один partwise-документ лише з бандурою: нижні два стани кожної сторінки,
 * зведені в одну партію на 2 стани (верхній = staff 1, нижній = staff 2), сторінки одна за одною.
 * Працює на рівні DOM, тож усе інше (системи, руки з <words>, ліги, форшлаги, тріолі) читає звичайний importMusicXml.
 *
 * Стан-джерело = (партія, номер стану в партії): Audiveris віддає або по партії на стан, або одну партію з <staves>2.
 * Нота чужого стану стає <forward> (щоб не зсунути курсор), чуже <direction> відкидається; після верхнього стану
 * <backup> на початок такту і йде нижній.
 */

export interface PageXml {
  /** Один документ на частину (Audiveris може розбити на mvt1, mvt2...); усі частини - та сама сторінка. */
  readonly parts: readonly string[];
}

export interface MergeResult {
  readonly xml: string;
  /** Стани, що лишилися, у сумі за сторінки. */
  readonly keptStaves: number;
  /** Верхні стани (голос тощо), що відкинуто. */
  readonly droppedStaves: number;
  /** Чи є темп у лишеній частині. */
  readonly hasTempo: boolean;
}

interface StaffSource {
  readonly part: Element;
  readonly staffNo: number;
}

const kids = (el: Element, tag?: string) => Array.from(el.children).filter((c) => !tag || c.tagName === tag);
const kid = (el: Element | undefined | null, tag: string) => (el ? kids(el, tag)[0] : undefined);
const numOf = (el: Element | undefined | null, tag: string) => {
  const t = kid(el, tag)?.textContent?.trim();
  return t ? Number(t) : undefined;
};

export function mergeBanduraStaves(pages: readonly PageXml[], title: string): MergeResult {
  const out = new DOMParser().parseFromString(
    '<score-partwise version="4.0"><movement-title/><part-list><score-part id="P1"><part-name>Бандура</part-name></score-part></part-list><part id="P1"/></score-partwise>',
    'application/xml',
  );
  out.getElementsByTagName('movement-title')[0].textContent = title;
  const outPart = out.getElementsByTagName('part')[0];

  let kept = 0;
  let dropped = 0;
  let hasTempo = false;
  let measureNo = 0;

  pages.forEach((page, pageIdx) => {
    page.parts.forEach((xml, chunkIdx) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('Audiveris повернув некоректний MusicXML');
      const root = doc.documentElement;
      if (root.tagName !== 'score-partwise') throw new Error(`Audiveris: несподіваний корінь <${root.tagName}>`);

      const all: StaffSource[] = kids(root, 'part').flatMap((part) => {
        const n = Math.max(1, numOf(kid(kids(part, 'measure')[0], 'attributes'), 'staves') ?? 1);
        return Array.from({ length: n }, (_, i) => ({ part, staffNo: i + 1 }));
      });
      if (!all.length) throw new Error('Audiveris: у файлі немає нот');
      const picked = all.slice(-2);
      kept += picked.length;
      dropped += all.length - picked.length;
      hasTempo ||= picked.some((s) => !!s.part.querySelector('sound[tempo], metronome'));

      const readers = picked.map((s) => new StaffReader(s));
      const count = Math.max(...picked.map((s) => kids(s.part, 'measure').length));
      for (let i = 0; i < count; i++) {
        const m = out.createElement('measure');
        m.setAttribute('number', String(++measureNo));
        const brk = i > 0 ? sourceBreak(picked, i) : chunkIdx > 0 ? 'new-system' : pageIdx > 0 ? 'new-page' : null;
        if (brk) {
          const p = out.createElement('print');
          p.setAttribute(brk, 'yes');
          m.appendChild(p);
        }
        readers.forEach((r, k) => {
          const nodes = r.measure(out, i, k === 0 ? 1 : 2);
          if (k > 0 && readers[0].endCursor > 0) m.appendChild(shift(out, 'backup', readers[0].endCursor)); // на початок такту
          nodes.forEach((n) => m.appendChild(n));
        });
        outPart.appendChild(m);
      }
    });
  });

  return { xml: new XMLSerializer().serializeToString(out), keptStaves: kept, droppedStaves: dropped, hasTempo };
}

/** Розрив системи всередині сторінки: за будь-яким із лишених станів. */
function sourceBreak(picked: StaffSource[], i: number): 'new-system' | null {
  for (const s of picked) {
    const p = kid(kids(s.part, 'measure')[i], 'print');
    if (p && (p.getAttribute('new-system') === 'yes' || p.getAttribute('new-page') === 'yes')) return 'new-system';
  }
  return null;
}

function shift(doc: Document, tag: 'backup' | 'forward', value: number): Element {
  const el = doc.createElement(tag);
  const d = doc.createElement('duration');
  d.textContent = String(value);
  el.appendChild(d);
  return el;
}

/** Читає один стан партії такт за тактом, ведучи divisions і курсор. */
class StaffReader {
  private divisions = 1;
  /** Курсор наприкінці останнього прочитаного такту, у його divisions. */
  endCursor = 0;
  private readonly measures: Element[];

  constructor(private readonly src: StaffSource) {
    this.measures = kids(src.part, 'measure');
  }

  measure(doc: Document, index: number, target: 1 | 2): Element[] {
    const src = this.measures[index];
    const nodes: Element[] = [];
    this.endCursor = 0;
    if (!src) return nodes;

    // Кожен такт самодостатній за divisions (інакше після склеювання стани мають різні одиниці).
    this.divisions = numOf(kid(src, 'attributes'), 'divisions') ?? this.divisions;
    nodes.push(attributes(doc, this.divisions));

    let cursor = 0;
    const mine = (el: Element) => (numOf(el, 'staff') ?? 1) === this.src.staffNo;
    const retarget = (el: Element) => {
      const c = doc.importNode(el, true) as Element;
      let st = kid(c, 'staff');
      if (!st) {
        st = doc.createElement('staff');
        c.appendChild(st);
      }
      st.textContent = String(target);
      kids(c, 'lyric').forEach((l) => c.removeChild(l)); // підписи під нотами - не вокал, інакше партія стала б «голосом»
      return c;
    };
    const copy = (el: Element) => doc.importNode(el, true) as Element;

    for (const el of kids(src)) {
      switch (el.tagName) {
        case 'attributes': {
          this.divisions = numOf(el, 'divisions') ?? this.divisions;
          const c = attributes(doc, this.divisions);
          if (target === 1) {
            for (const tag of ['key', 'time']) kids(el, tag).forEach((x) => c.appendChild(copy(x)));
          }
          for (const clef of kids(el, 'clef')) {
            if (Number(clef.getAttribute('number') ?? 1) !== this.src.staffNo) continue;
            const cc = copy(clef);
            cc.setAttribute('number', String(target));
            c.appendChild(cc);
          }
          nodes.push(c);
          break;
        }
        case 'note': {
          const advances = !kid(el, 'chord') && !kid(el, 'grace');
          const d = numOf(el, 'duration') ?? 0;
          if (mine(el)) {
            nodes.push(retarget(el));
            if (advances) cursor += d;
          } else if (advances) {
            cursor += d;
            if (d > 0) nodes.push(shift(doc, 'forward', d));
          }
          break;
        }
        case 'direction':
          if (mine(el)) nodes.push(retarget(el));
          break;
        case 'backup':
          cursor -= numOf(el, 'duration') ?? 0;
          nodes.push(copy(el));
          break;
        case 'forward':
          cursor += numOf(el, 'duration') ?? 0;
          nodes.push(copy(el));
          break;
        case 'barline':
        case 'sound':
          nodes.push(copy(el));
          break;
      }
    }
    this.endCursor = cursor;
    return nodes;
  }
}

function attributes(doc: Document, divisions: number): Element {
  const a = doc.createElement('attributes');
  const d = doc.createElement('divisions');
  d.textContent = String(divisions);
  a.appendChild(d);
  return a;
}
