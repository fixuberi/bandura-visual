import { Fraction, type Score } from '../../core/score';
import type { Timeline } from '../../core/timeline';
import { formatTime } from '../text/format-time';
import { notesMissingLabel, pitchName } from '../text/pitch-name';

export interface MissingReport {
  title: string;
  items: { id: string; t: number; time: string; pitch: string }[];
}

/** Q5: notes with no string are only reported — «N нот немає на вашій бандурі» + where and what they are. */
export function describeMissing(piece: { score: Score; timeline: Timeline } | null): MissingReport | null {
  const missing = piece?.timeline.missing ?? [];
  if (!piece || !missing.length) return null;
  const secPerQuarter = 60 / piece.score.tempoBpm;
  return {
    title: notesMissingLabel(missing.length),
    items: missing.map((n) => {
      const t = Fraction.toNumber(n.start) * secPerQuarter;
      return { id: n.id, t, time: formatTime(t), pitch: pitchName(n.spelling) };
    }),
  };
}
