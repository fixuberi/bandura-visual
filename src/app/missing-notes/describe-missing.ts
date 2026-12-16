import type { Instrument } from '../../core/instrument';
import { Fraction, type Score } from '../../core/score';
import type { Timeline } from '../../core/timeline';
import { formatTime } from '../text/format-time';
import { notesMissingLabel, pitchName } from '../text/pitch-name';

export interface MissingItem {
  id: string;
  t: number;
  time: string;
  pitch: string;
  /** Manual string (stringOverride) id, '' = none. */
  stringId: string;
}

export interface MissingReport {
  /** Null when every note has a string (only manual choices are left to show). */
  title: string | null;
  /** Notes with no string (Timeline.missing). */
  items: MissingItem[];
  /**
   * Bandura notes with a string chosen by hand that differs from what this bandura would pick itself (no string for the
   * pitch, or another one) — listed so the choice can be seen and undone (N11).
   */
  chosen: MissingItem[];
}

/**
 * Q5: notes with no string are reported — «N нот немає на вашій бандурі» + where and what they are; M3a: each can get
 * a string by hand (stringOverride), and those choices stay listed (clear → back to missing, or to the bandura's own string).
 * N11: a manual string is kept across banduras (ids `s${order}`), so «chosen» is every override that differs from the
 * active bandura's `mapPitch` — also where the pitch does have a string on this bandura. An override equal to it is not listed.
 */
export function describeMissing(piece: { score: Score; timeline: Timeline } | null, instrument: Instrument): MissingReport | null {
  if (!piece) return null;
  const secPerQuarter = 60 / piece.score.tempoBpm;
  const bandura = new Set(piece.score.parts.filter((p) => p.role === 'bandura').map((p) => p.id));
  const item = (n: Score['notes'][number]): MissingItem => {
    const t = Fraction.toNumber(n.start) * secPerQuarter;
    return { id: n.id, t, time: formatTime(t), pitch: pitchName(n.spelling), stringId: n.stringOverride ?? '' };
  };
  const items = piece.timeline.missing.map(item);
  const chosen = piece.score.notes
    .filter((n) => bandura.has(n.partId) && n.stringOverride && n.stringOverride !== instrument.mapPitch(n.pitchMidi)?.id)
    .map(item);
  if (!items.length && !chosen.length) return null;
  return { title: items.length ? notesMissingLabel(items.length) : null, items, chosen };
}
