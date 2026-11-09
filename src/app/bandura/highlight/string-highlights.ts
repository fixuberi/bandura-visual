import type { Hand } from '../../../core/score';
import type { StringEvent } from '../../../core/timeline';

export type StringPhase = 'now' | 'next';

export interface StringHighlight {
  phase: StringPhase;
  hand?: Hand;
  /** 'next' only: 0 when the pluck is a whole window away → 1 when it is due. */
  approach: number;
}

/** How far ahead «next» looks, in wall-clock seconds (scaled by tempo into composition seconds). */
export const NEXT_WINDOW_S = 1.5;
/** A pluck stays «now» at least this long, so grace notes are visible. Composition seconds. */
export const MIN_NOW_S = 0.08;

/**
 * Per-frame question: which strings are sounding now, which come next?
 * Built once per Timeline; each call costs O(log n + events in the window). Strings absent from the result are idle.
 * A sounding string wins over its next pluck; among several, the latest «now» and the earliest «next» win.
 */
export function createHighlighter(events: readonly StringEvent[]) {
  const sorted = [...events].sort((a, b) => a.tOn - b.tOn);
  const longest = sorted.reduce((m, e) => Math.max(m, e.tOff - e.tOn, MIN_NOW_S), MIN_NOW_S);

  return (now: number, lookahead: number): Map<string, StringHighlight> => {
    const result = new Map<string, StringHighlight>();
    const nowOn = new Map<string, number>();
    for (let i = lowerBound(sorted, now - longest); i < sorted.length; i++) {
      const e = sorted[i];
      if (e.tOn > now + lookahead) break;
      if (e.tOn <= now) {
        if (now < Math.max(e.tOff, e.tOn + MIN_NOW_S) && e.tOn >= (nowOn.get(e.stringId) ?? -Infinity)) {
          nowOn.set(e.stringId, e.tOn);
          result.set(e.stringId, highlight('now', e.hand, 1));
        }
      } else if (!result.has(e.stringId)) {
        result.set(e.stringId, highlight('next', e.hand, 1 - (e.tOn - now) / lookahead));
      }
    }
    return result;
  };
}

function highlight(phase: StringPhase, hand: Hand | undefined, approach: number): StringHighlight {
  return hand ? { phase, hand, approach } : { phase, approach };
}

/** First index with tOn ≥ t. */
function lowerBound(events: readonly StringEvent[], t: number): number {
  let lo = 0;
  let hi = events.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (events[mid].tOn < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
