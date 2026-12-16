import { Injectable, computed, inject, signal } from '@angular/core';
import { MY_BANDURA, createInstrument, type InstrumentDef } from '../../core/instrument';
import type { CalibrationInfo, StoredCalibration } from '../../core/library';
import type { RecordingCalibration } from '../../core/recognition/recording';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { sameInstrument } from './same-instrument';

interface ActiveState {
  readonly def: InstrumentDef;
  readonly calibration: StoredCalibration | null;
  /** Calibrations of `def`, newest first. */
  readonly history: readonly CalibrationInfo[];
}

/** No library (jsdom, a browser without IndexedDB) or no banduras in it: «Моя бандура» with its table Hz. */
const FALLBACK: ActiveState = { def: MY_BANDURA, calibration: null, history: [] };

/**
 * Which bandura plays (BV-30): the one owner of the active bandura, its calibration and calibration history (critic #2).
 * Everything else reads it from here or from `PlayerSession.instrument`; nobody keeps a copy.
 *
 *   read          core/library `activeInstrument()` = {def, calibration} in one transaction (+ `calibrations(id)` for the
 *                 history). Runs on start (`ready`; main.ts awaits it before reopening the last piece, critic #3) and
 *                 after every change made here. A newer read wins over an older one still in flight.
 *   instrument    computed: `createInstrument(def, calibration)` — the calibration's measured Hz sound (D32, N9). Its
 *                 `equal` (same-instrument.ts) keeps the old object while strings, notes and Hz stay the same, so a
 *                 re-read or a rename does not reload the player (critic #4a).
 *   → player      after each read, `PlayerSession.setInstrument(instrument)` — explicitly, no effect (critic #4c); the
 *                 player rebuilds the piece only when the instrument really changed, keeping position, loop, tempo,
 *                 play state and undo (N3).
 *   setActive(id)              library `setActiveInstrument` → read.
 *   saveCalibration(cal, name) stored for `cal.instrumentId` (not "the active one": a job may finish after a switch) →
 *                              read; it plays only if it belongs to the active bandura.
 * Without a library: «Моя бандура», empty history; a calibration is kept in memory only.
 * The bandura's display name: `def().name` (the instrument's `name` is not part of its equality).
 * Errors go to PlayerSession.error, like every other error; `ready` never rejects.
 */
@Injectable({ providedIn: 'root' })
export class InstrumentSession {
  private readonly library = inject(LIBRARY);
  private readonly player = inject(PlayerSession);
  private readonly state = signal<ActiveState>(FALLBACK);
  private reads = 0;

  readonly def = computed(() => this.state().def);
  /** The active bandura's calibration that plays and recognizes; null = not calibrated. */
  readonly calibration = computed(() => this.state().calibration);
  readonly history = computed(() => this.state().history);
  readonly instrument = computed(() => createInstrument(this.def(), this.calibration()?.calibration), { equal: sameInstrument });
  /** The first read is done (the player already has the active bandura). */
  readonly ready: Promise<void> = this.read();

  /** Makes another bandura the active one. False on an error (unknown / deleted id, storage). */
  async setActive(id: string): Promise<boolean> {
    if (!this.library) {
      if (id === this.def().id) return true;
      this.player.error.set(`Бандуру не знайдено: ${id}`);
      return false;
    }
    try {
      await this.library.setActiveInstrument(id);
    } catch (e) {
      this.player.error.set(`Бібліотека: не вдалося вибрати бандуру: ${message(e)}`);
      return false;
    }
    await this.read();
    return true;
  }

  /** Keeps a calibration for its own bandura (`instrumentId`); it becomes that bandura's active one. False on an error. */
  async saveCalibration(calibration: RecordingCalibration, sourceName: string): Promise<boolean> {
    if (!this.library) {
      this.keepInMemory(calibration, sourceName);
      return true;
    }
    try {
      await this.library.saveCalibration(calibration, sourceName);
    } catch (e) {
      this.player.error.set(`Бібліотека: не вдалося зберегти калібрування: ${message(e)}`);
      return false;
    }
    await this.read();
    return true;
  }

  private async read(): Promise<void> {
    const n = ++this.reads;
    let next = FALLBACK;
    if (this.library) {
      try {
        const active = await this.library.activeInstrument();
        if (active) next = { ...active, history: await this.library.calibrations(active.def.id) };
      } catch (e) {
        if (n === this.reads) this.player.error.set(`Бібліотека: не вдалося прочитати бандуру: ${message(e)}`);
        return;
      }
    }
    if (n === this.reads) this.apply(next);
  }

  private keepInMemory(calibration: RecordingCalibration, sourceName: string): void {
    const s = this.state();
    if (calibration.instrumentId !== s.def.id) return;
    const info: CalibrationInfo = { id: globalThis.crypto.randomUUID(), instrumentId: s.def.id, createdAt: Date.now(), sourceName };
    this.apply({ ...s, calibration: { ...info, calibration }, history: [info, ...s.history] });
  }

  private apply(next: ActiveState): void {
    this.state.set(next);
    this.player.setInstrument(this.instrument());
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
