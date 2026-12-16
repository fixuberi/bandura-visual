import type { Instrument } from '../../core/instrument';
import type { Timeline } from '../../core/timeline';
import { SilentTransport } from '../transport/silent-transport';

/** Specs only: a SilentTransport that records every `load` — what the synth would be given (critic #14). */
export class SpyTransport extends SilentTransport {
  readonly loads: { readonly timeline: Timeline; readonly instrument: Instrument; readonly tempoBpm: number }[] = [];

  override load(timeline: Timeline, instrument: Instrument, tempoBpm: number): void {
    this.loads.push({ timeline, instrument, tempoBpm });
    super.load(timeline, instrument, tempoBpm);
  }

  /** The instrument of the last load (null = never loaded). */
  get instrument(): Instrument | null {
    return this.loads.at(-1)?.instrument ?? null;
  }
}
