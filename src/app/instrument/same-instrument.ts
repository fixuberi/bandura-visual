import type { Instrument } from '../../core/instrument';

/**
 * Whether two Instruments play and read the same (critic #4a): same id and, string by string, the same name, written
 * note, reference Hz and sounding Hz. The bandura's own name is left out on purpose: renaming it must not reload the
 * player (read the name from `InstrumentSession.def`). Used as the `equal` of both instrument signals.
 */
export function sameInstrument(a: Instrument, b: Instrument): boolean {
  if (a === b) return true;
  if (a.id !== b.id || a.transposition !== b.transposition || a.strings.length !== b.strings.length) return false;
  return a.strings.every((s, i) => {
    const t = b.strings[i];
    return s.id === t.id && s.name === t.name && s.writtenMidi === t.writtenMidi && s.referenceHz === t.referenceHz && s.hz === t.hz;
  });
}
