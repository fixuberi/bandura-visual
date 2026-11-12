/**
 * Вихід Audiveris (MusicXML, як є) -> один partwise-документ із двома партіями, сторінки одна за одною:
 *   P1 «Бандура» - два НИЖНІ стани кожної сторінки (верхній = staff 1, нижній = staff 2), без <lyric>;
 *   P2 «Голос»   - стан ПРЯМО НАД ними, якщо на сторінці їх ≥ 3 (з текстом пісні). Вище - відкидається.
 * Обидві партії мають такти один до одного (порожній такт голосу, де голосу немає) і ті самі <print>-розриви,
 * тож системи спільні. Працює на рівні DOM, тож усе інше (системи, руки з <words>, ліги, форшлаги, тріолі)
 * читає звичайний importMusicXml. Роль партій ставить scoreFromScan за id, не за наявністю тексту.
 *
 * Стан-джерело = (партія, номер стану в партії): Audiveris віддає або по партії на стан, або одну партію з <staves>2.
 * Нота чужого стану стає <forward> (щоб не зсунути курсор), чуже <direction> відкидається; після верхнього стану
 * бандури <backup> на початок такту і йде нижній.
 * Рамки голівок на скані (M3b): note-boxes/ позначає ноти джерела атрибутом SCAN_BOX_ATTR до копіювання.
 */
import { markNoteBoxes, readOmrSheet } from './note-boxes';

export interface PageXml {
  /** Один документ на частину (Audiveris може розбити на mvt1, mvt2...); усі частини - та сама сторінка. */
  readonly parts: readonly string[];
  /** Аркуш проєкту Audiveris (.omr → sheet#1.xml) цієї сторінки: звідти рамки голівок (note-boxes). */
  readonly omrSheet?: string | null;
  /** Розмір збереженого PNG сторінки (рамки масштабуються до нього, якщо Audiveris бачив інший). */
  readonly image?: { readonly width: number; readonly height: number } | null;
}

export const BANDURA_PART_ID = 'P1';
export const VOICE_PART_ID = 'P2';

export interface MergeResult {
  readonly xml: string;
  /** Частин сторінок (mvt), де знайшовся стан голосу. */
  readonly voiceStaves: number;
  /** Стани над голосом, що відкинуто. */
  readonly droppedStaves: number;
  /** Чи є темп у лишених станах. */
  readonly hasTempo: boolean;
  /** Нот із позицією в MusicXML / з них отримали рамку голівки (note-boxes). */
  readonly placedNotes: number;
  readonly boxedNotes: number;
}

interface StaffSource {
  readonly part: Element;
  readonly staffNo: number;
}

/** Куди йде стан: голос (своя партія, staff 1) або верхній / нижній стан бандури. */
type Target = 'voice' | 'treble' | 'bass';

const kids = (el: Element, tag?: string) => Array.from(el.children).filter((c) => !tag || c.tagName === tag);
const kid = (el: Element | undefined | null, tag: string) => (el ? kids(el, tag)[0] : undefined);
const numOf = (el: Element | undefined | null, tag: string) => {
  const t = kid(el, tag)?.textContent?.trim();
  return t ? Number(t) : undefined;
};

export function mergeScanStaves(pages: readonly PageXml[], title: string): MergeResult {
  const out = new DOMParser().parseFromString(
    `<score-partwise version="4.0"><movement-title/><part-list>` +
      `<score-part id="${BANDURA_PART_ID}"><part-name>Бандура</part-name></score-part>` +
      `<score-part id="${VOICE_PART_ID}"><part-name>Голос</part-name></score-part>` +
      `</part-list><part id="${BANDURA_PART_ID}"/><part id="${VOICE_PART_ID}"/></score-partwise>`,
    'application/xml',
  );
  out.getElementsByTagName('movement-title')[0].textContent = title;
  const [banduraPart, voicePart] = Array.from(out.getElementsByTagName('part'));

  let voiceStaves = 0;
  let dropped = 0;
  let hasTempo = false;
  let measureNo = 0;

  let placedNotes = 0;
  let boxedNotes = 0;
  pages.forEach((page, pageIdx) => {
    const sheet = page.omrSheet ? readOmrSheet(page.omrSheet) : null;
    let systemOffset = 0;
    page.parts.forEach((xml, chunkIdx) => {
      const doc = new DOMParser().parseFromString(xml, 'application/xml');
      if (doc.getElementsByTagName('parsererror').length) throw new Error('Audiveris повернув некоректний MusicXML');
      const root = doc.documentElement;
      if (root.tagName !== 'score-partwise') throw new Error(`Audiveris: несподіваний корінь <${root.tagName}>`);
      // Рамки голівок - атрибутом на <note> джерела; StaffReader копіює ноти разом із ним.
      const boxes = markNoteBoxes(doc, sheet, { page: pageIdx + 1, systemOffset, image: page.image ?? undefined });
      systemOffset += boxes.systems;
      placedNotes += boxes.notes;
      boxedNotes += boxes.boxed;

      const all: StaffSource[] = kids(root, 'part').flatMap((part) => {
        const n = Math.max(1, numOf(kid(kids(part, 'measure')[0], 'attributes'), 'staves') ?? 1);
        return Array.from({ length: n }, (_, i) => ({ part, staffNo: i + 1 }));
      });
      if (!all.length) throw new Error('Audiveris: у файлі немає нот');
      const bandura = all.slice(-2);
      const voice = all.length >= 3 ? all[all.length - 3] : null;
      if (voice) voiceStaves++;
      dropped += Math.max(0, all.length - 3);
      const picked = voice ? [...bandura, voice] : bandura;
      hasTempo ||= picked.some((s) => !!s.part.querySelector('sound[tempo], metronome'));

      const readers = bandura.map((s, k) => new StaffReader(s, k === 0 ? 'treble' : 'bass'));
      const voiceReader = voice ? new StaffReader(voice, 'voice') : null;
      const count = Math.max(...picked.map((s) => kids(s.part, 'measure').length));
      for (let i = 0; i < count; i++) {
        const mb = out.createElement('measure');
        const mv = out.createElement('measure');
        mb.setAttribute('number', String(++measureNo));
        mv.setAttribute('number', String(measureNo));
        const brk = i > 0 ? sourceBreak(picked, i) : chunkIdx > 0 ? 'new-system' : pageIdx > 0 ? 'new-page' : null;
        if (brk) {
          for (const m of [mb, mv]) {
            const p = out.createElement('print');
            p.setAttribute(brk, 'yes');
            m.appendChild(p);
          }
        }
        readers.forEach((r, k) => {
          const nodes = r.measure(out, i);
          if (k > 0 && readers[0].endCursor > 0) mb.appendChild(shift(out, 'backup', readers[0].endCursor)); // на початок такту
          nodes.forEach((n) => mb.appendChild(n));
        });
        voiceReader?.measure(out, i).forEach((n) => mv.appendChild(n));
        banduraPart.appendChild(mb);
        voicePart.appendChild(mv);
      }
    });
  });

  return { xml: new XMLSerializer().serializeToString(out), voiceStaves, droppedStaves: dropped, hasTempo, placedNotes, boxedNotes };
}

/** Розрив системи всередині сторінки: за будь-яким із лишених станів (голос теж). */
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

/** Читає один стан партії такт за тактом у стан `target`, ведучи divisions і курсор. */
class StaffReader {
  private divisions = 1;
  /** Курсор наприкінці останнього прочитаного такту, у його divisions. */
  endCursor = 0;
  private readonly measures: Element[];

  constructor(
    private readonly src: StaffSource,
    private readonly target: Target,
  ) {
    this.measures = kids(src.part, 'measure');
  }

  measure(doc: Document, index: number): Element[] {
    const target = this.target === 'bass' ? 2 : 1;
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
      // Текст під нотами бандури - не вокал, а випадкові підписи Audiveris; у голосу це слова пісні.
      if (this.target !== 'voice') kids(c, 'lyric').forEach((l) => c.removeChild(l));
      return c;
    };
    const copy = (el: Element) => doc.importNode(el, true) as Element;

    for (const el of kids(src)) {
      switch (el.tagName) {
        case 'attributes': {
          this.divisions = numOf(el, 'divisions') ?? this.divisions;
          const c = attributes(doc, this.divisions);
          if (this.target !== 'bass') {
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
