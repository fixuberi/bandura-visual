/**
 * core/instrument — which strings exist and which string plays a given note or frequency.
 *
 * An instrument is DATA (`InstrumentDef`: strings with written note, measured Hz and SVG geometry — model.ts).
 * Another bandura is another preset in presets/, not new code. `createInstrument` adds the two lookups:
 *
 *   mapPitch(midi)  — notation → string: exact match on the written MIDI number (O15, PRD Q2g:
 *                     "play what is written"). Chromatic notes the bandura lacks → null (Timeline `missing`).
 *   mapFrequency(hz) — audio → string: nearest measured Hz within ±50 cents, else null (tuner, transcription).
 *
 * Written note and real pitch differ on purpose: this bandura sounds ~a minor third below the names (PRD §3).
 */
import type { InstrumentDef, StringDef } from './model';
import { MY_BANDURA } from './presets/my-bandura';

export type { InstrumentDef, Line, StringDef, StringGroup } from './model';

export interface Instrument extends InstrumentDef {
  mapPitch(midi: number): StringDef | null;
  mapFrequency(hz: number): StringDef | null;
}

/** Max distance for `mapFrequency`, in cents. */
const FREQ_TOLERANCE_CENTS = 50;

export function createInstrument(def: InstrumentDef): Instrument {
  const strings = [...def.strings].sort((a, b) => a.order - b.order);
  const byMidi = new Map<number, StringDef>();
  for (const s of strings) if (!byMidi.has(s.writtenMidi)) byMidi.set(s.writtenMidi, s);

  return {
    ...def,
    strings,
    mapPitch: (midi) => byMidi.get(midi) ?? null,
    mapFrequency: (hz) => {
      if (!(hz > 0)) return null;
      let best: StringDef | null = null;
      let bestCents = Infinity;
      for (const s of strings) {
        const cents = Math.abs(1200 * Math.log2(hz / s.hz));
        if (cents < bestCents) [best, bestCents] = [s, cents];
      }
      return bestCents <= FREQ_TOLERANCE_CENTS ? best : null;
    },
  };
}

/** The user's bandura (PRD §3), ready to use. */
export const myBandura: Instrument = createInstrument(MY_BANDURA);
