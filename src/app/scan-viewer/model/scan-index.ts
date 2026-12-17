import { secondsAt } from '../../../core/timeline';
import { Fraction, type Score } from '../../../core/score';
import type { Timeline } from '../../../core/timeline';

/** A note's notehead on a scan page: pixels of the stored page PNG (Note.scanBox). */
export interface NoteBox {
  id: string;
  /** 1-based page (= library page index + 1). */
  page: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Bandura note (selectable in the editor); false = voice. */
  editable: boolean;
}

interface Sounding {
  id: string;
  tOn: number;
  tOff: number;
}

/**
 * Piano-roll ↔ scan, without pixels of the screen: which box belongs to which note, which note a click on a page hits,
 * when a note sounds (seek) and which notes sound at a playback second. Built once per Score/Timeline (pure).
 */
export class ScanIndex {
  private readonly byId = new Map<string, NoteBox>();
  private readonly byPage = new Map<number, NoteBox[]>();
  private readonly onsets = new Map<string, number>();
  /** By tOn. */
  private readonly sounding: Sounding[];
  private readonly longest: number;

  constructor(score: Score | null, timeline: Timeline | null) {
    const bandura = new Set(score?.parts.filter((p) => p.role === 'bandura').map((p) => p.id) ?? []);
    for (const n of score?.notes ?? []) {
      if (!n.scanBox) continue;
      const [x, y, w, h] = n.scanBox.bbox;
      const box: NoteBox = { id: n.id, page: n.scanBox.page, x, y, w, h, editable: bandura.has(n.partId) };
      this.byId.set(n.id, box);
      const list = this.byPage.get(box.page) ?? [];
      list.push(box);
      this.byPage.set(box.page, list);
    }
    const spans: Sounding[] = [
      ...(timeline?.events ?? []).map((e) => ({ id: e.noteId, tOn: e.tOn, tOff: e.tOff })),
      ...(timeline?.melody ?? []).map((e) => ({ id: e.noteId, tOn: e.tOn, tOff: e.tOff })),
    ];
    for (const n of timeline?.missing ?? []) {
      if (score) spans.push({ id: n.id, tOn: secondsAt(score, n.start), tOff: secondsAt(score, Fraction.add(n.start, n.duration)) });
    }
    this.sounding = spans.sort((a, b) => a.tOn - b.tOn);
    for (const s of this.sounding) if (!this.onsets.has(s.id)) this.onsets.set(s.id, s.tOn);
    this.longest = this.sounding.reduce((m, s) => Math.max(m, s.tOff - s.tOn), 0);
  }

  get size(): number {
    return this.byId.size;
  }

  box(id: string): NoteBox | null {
    return this.byId.get(id) ?? null;
  }

  boxes(page: number): readonly NoteBox[] {
    return this.byPage.get(page) ?? [];
  }

  /** The box under (x, y) of a page (page pixels), or the nearest one within `slop` px of its edge. */
  hit(page: number, x: number, y: number, slop = 0): NoteBox | null {
    let best: NoteBox | null = null;
    let bestD = Infinity;
    for (const b of this.boxes(page)) {
      const dx = Math.max(b.x - x, 0, x - (b.x + b.w));
      const dy = Math.max(b.y - y, 0, y - (b.y + b.h));
      const d = Math.hypot(dx, dy);
      // Inside several (chord heads touch): the one whose centre is closest.
      const rank = d === 0 ? -1 / (1 + Math.hypot(x - b.x - b.w / 2, y - b.y - b.h / 2)) : d;
      if (d <= slop && rank < bestD) {
        best = b;
        bestD = rank;
      }
    }
    return best;
  }

  /** Playback second where the note starts (graces: their own onset), null if it does not sound. */
  secondsOf(id: string): number | null {
    return this.onsets.get(id) ?? null;
  }

  /** Ids of the notes with a box that sound at second `t`. */
  soundingAt(t: number): string[] {
    return this.spansAt(t).map((s) => s.id);
  }

  /** The sounding notes that started last (onsets within 1 ms are one group): what playback is at, not what is held. */
  leadingAt(t: number): string[] {
    const spans = this.spansAt(t);
    const latest = spans.reduce((m, s) => Math.max(m, s.tOn), -Infinity);
    return spans.filter((s) => latest - s.tOn <= 0.001).map((s) => s.id);
  }

  private spansAt(t: number): Sounding[] {
    const out: Sounding[] = [];
    let lo = 0;
    let hi = this.sounding.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.sounding[mid].tOn < t - this.longest) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < this.sounding.length && this.sounding[i].tOn <= t; i++) {
      const s = this.sounding[i];
      if (t < s.tOff && this.byId.has(s.id)) out.push(s);
    }
    return out;
  }
}
