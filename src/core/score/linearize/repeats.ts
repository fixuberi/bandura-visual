/** What expansion needs to know about one written measure. */
export interface BarFlow {
  forwardRepeat: boolean;
  /** `times` of a backward repeat closing this measure. */
  backwardRepeat?: number;
  /** Volta numbers if the measure lies inside an ending. */
  ending?: number[];
  endingStop: boolean;
}

/**
 * Written measures → played order (indices into `bars`), so the Score is linear (O15).
 * Handles |: :| (with `times`) and voltas 1./2. D.C./D.S./Fine are not expanded.
 */
export function expandRepeats(bars: BarFlow[]): number[] {
  const order: number[] = [];
  let i = 0;
  let repeatStart = 0;
  let pass = 1;
  let guard = bars.length * 100 + 10;

  while (i < bars.length && guard-- > 0) {
    const b = bars[i];
    if (b.forwardRepeat && i !== repeatStart) {
      repeatStart = i;
      pass = 1;
    }
    if (b.ending && !b.ending.includes(pass)) {
      i++;
      continue;
    }
    order.push(i);
    if (b.backwardRepeat && pass < b.backwardRepeat) {
      pass++;
      i = repeatStart;
      continue;
    }
    if (b.backwardRepeat || (b.ending && b.endingStop)) {
      // Section finished: a later :| without |: repeats from here.
      pass = 1;
      repeatStart = i + 1;
    }
    i++;
  }
  return order;
}
