import { Injectable, computed, inject, signal } from '@angular/core';
import { MY_BANDURA, createInstrument, type InstrumentDef } from '../../core/instrument';
import type { BanduraState, CalibrationInfo, StoredCalibration } from '../../core/library';
import type { RecordingCalibration } from '../../core/recognition/recording';
import { LIBRARY } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { sameInstrument } from './same-instrument';

interface State {
  /** Always one of `banduras`. */
  readonly activeId: string;
  /** Live banduras, oldest first; each with its current calibration and history (newest first). Never empty. */
  readonly banduras: readonly BanduraState[];
  /** The library answered with no live banduras (W5); `banduras` is then the «Моя бандура» fallback for playing. */
  readonly empty: boolean;
}

/** No library (jsdom, a browser without IndexedDB), or no banduras in it (`EMPTY`): «Моя бандура» with its table Hz. */
const FALLBACK: State = { activeId: MY_BANDURA.id, banduras: [{ def: MY_BANDURA, current: null, history: [] }], empty: false };
const EMPTY: State = { ...FALLBACK, empty: true };

/**
 * The banduras (BV-30, BV-34): the one owner of all banduras, which one plays, their calibrations and histories
 * (critic #2). Everything else reads them from here or from `PlayerSession.instrument`; nobody keeps a copy.
 *
 *   read          core/library `banduras()` = {activeId, items} in one transaction (BV-34 critic #1). Runs on start
 *                 (`ready`; main.ts awaits it before reopening the last piece) and after every change made here. A newer
 *                 read wins over an older one still in flight; a failed read leaves the state as it was.
 *   state         `banduras` (all, oldest first), `activeId`; `def` / `calibration` / `history` = the active item's;
 *                 `bandura(id)` = an item by id, the active one when unknown.
 *   instrument    computed: `createInstrument(def, calibration)` — the calibration's measured Hz sound (D32, N9). Its
 *                 `equal` (same-instrument.ts) keeps the old object while strings, notes and Hz stay the same.
 *   → player      after each read `apply` hands it to `PlayerSession.setInstrument` — explicitly, no effect — and only
 *                 when the player does not already play the same (`sameInstrument`). So renaming, adding, pinning a calibration of another
 *                 bandura or a plain re-read never reload the piece; a real change rebuilds it once, keeping position,
 *                 loop, tempo, play state and undo (N3).
 *   setActive(id)                        library `setActiveInstrument` → read.
 *   add(def?) → id                       `saveInstrument`; default = the «Моя бандура» preset, a new id, «Бандура N»
 *                                        (N = count + 1, a taken name skipped); BV-33's wizard passes its own def.
 *   saveBandura(def, cal, sourceName)    BV-14 wizard: library `saveBandura` (def + calibration, one transaction, X5) → ONE read, so
 *                                        at most one `player.setInstrument`. The new bandura is not made active (W7). False on an
 *                                        error (also without a library).
 *   newName()                            «Бандура N» for a new bandura (the wizard's default name).
 *   empty                                signal: the library has no live banduras (W5: the wizard opens itself); the session
 *                                        still plays «Моя бандура». False without a library.
 *   rename(id, name)                     `renameInstrument` → read.
 *   remove(id)                           `deleteInstrument` (with its calibrations) → read. A pending calibration of it
 *                                        in RecordingRecognizer disappears on its own: the recognizer shows `pending`
 *                                        only while its bandura is in `banduras` (it injects this service, so this
 *                                        service cannot call it back).
 *   setCurrentCalibration(inst, cal)     `setActiveCalibration` (pin, I10) → read.
 *   saveCalibration(cal, name)           stored for `cal.instrumentId` (not "the active one": a job may finish after a
 *                                        switch) → read; it plays only if it belongs to the active bandura.
 * Without a library: «Моя бандура» only; a calibration and a rename are kept in memory, the rest is an error.
 * Display name: `def().name` / `bandura(id).def.name` (the instrument's `name` is not part of its equality).
 * Errors go to PlayerSession.error («Бібліотека: …»), like every other error; methods return false / null; `ready` never
 * rejects.
 */
@Injectable({ providedIn: 'root' })
export class InstrumentSession {
  private readonly library = inject(LIBRARY);
  private readonly player = inject(PlayerSession);
  private readonly state = signal<State>(FALLBACK);
  private reads = 0;

  /** All live banduras, oldest first. */
  readonly banduras = computed(() => this.state().banduras);
  /** The bandura that plays. */
  readonly activeId = computed(() => this.state().activeId);
  private readonly active = computed(() => this.bandura(this.activeId()));
  readonly def = computed(() => this.active().def);
  /** The active bandura's calibration that plays and recognizes; null = not calibrated. */
  readonly calibration = computed<StoredCalibration | null>(() => this.active().current);
  /** The active bandura's calibrations, newest first. */
  readonly history = computed<readonly CalibrationInfo[]>(() => this.active().history);
  readonly instrument = computed(() => createInstrument(this.def(), this.calibration()?.calibration), { equal: sameInstrument });
  /** No live banduras in the library (W5). */
  readonly empty = computed(() => this.state().empty);
  /** The first read is done (the player already has the active bandura). */
  readonly ready: Promise<void> = this.read();

  /** The bandura with this id; the active one when the id is null or unknown (e.g. deleted meanwhile). */
  bandura(id: string | null): BanduraState {
    const { activeId, banduras } = this.state();
    return banduras.find((b) => b.def.id === id) ?? banduras.find((b) => b.def.id === activeId) ?? banduras[0];
  }

  /** Makes another bandura the active one. False on an error (unknown / deleted id, storage). */
  async setActive(id: string): Promise<boolean> {
    if (!this.library) {
      if (id === this.activeId()) return true;
      this.player.error.set(`Бандуру не знайдено: ${id}`);
      return false;
    }
    return this.change(() => this.library!.setActiveInstrument(id), 'вибрати бандуру');
  }

  /** Adds a bandura (default: the «Моя бандура» preset named «Бандура N»). Its id, or null on an error. */
  async add(def?: InstrumentDef): Promise<string | null> {
    const next = def ?? { ...MY_BANDURA, id: globalThis.crypto.randomUUID(), name: this.newName() };
    if (!this.library) {
      this.player.error.set('Бібліотека недоступна: бандуру не додано');
      return null;
    }
    return (await this.change(() => this.library!.saveInstrument(next), 'додати бандуру')) ? next.id : null;
  }

  /** Wizard save: the bandura and its calibration in one library transaction, then one read. False on an error. */
  async saveBandura(def: InstrumentDef, calibration: RecordingCalibration, sourceName: string): Promise<boolean> {
    if (!this.library) {
      this.player.error.set('Бібліотека недоступна: бандуру не збережено');
      return false;
    }
    return this.change(() => this.library!.saveBandura(def, calibration, sourceName), 'зберегти бандуру');
  }

  /** Renames a bandura (trimmed; empty → error). Never reloads the player. */
  async rename(id: string, name: string): Promise<boolean> {
    if (!this.library) {
      const clean = name.trim();
      const s = this.state();
      if (!clean || !s.banduras.some((b) => b.def.id === id)) {
        this.player.error.set(`Бібліотека: не вдалося перейменувати бандуру: ${clean ? `не знайдено: ${id}` : 'назва порожня'}`);
        return false;
      }
      this.apply({ ...s, banduras: s.banduras.map((b) => (b.def.id === id ? { ...b, def: { ...b.def, name: clean } } : b)) });
      return true;
    }
    return this.change(() => this.library!.renameInstrument(id, name), 'перейменувати бандуру');
  }

  /** Deletes a bandura with its calibration history (not the last one). */
  async remove(id: string): Promise<boolean> {
    if (!this.library) {
      this.player.error.set('Бібліотека недоступна: бандуру не видалено');
      return false;
    }
    return this.change(() => this.library!.deleteInstrument(id), 'видалити бандуру');
  }

  /** Makes a stored calibration the one its bandura plays (I10); on the active bandura the synth plays it at once. */
  async setCurrentCalibration(instrumentId: string, calibrationId: string): Promise<boolean> {
    if (!this.library) {
      this.player.error.set('Бібліотека недоступна: калібрування не вибрано');
      return false;
    }
    return this.change(() => this.library!.setActiveCalibration(instrumentId, calibrationId), 'вибрати калібрування');
  }

  /** Keeps a calibration for its own bandura (`instrumentId`); it becomes that bandura's current one. False on an error. */
  async saveCalibration(calibration: RecordingCalibration, sourceName: string): Promise<boolean> {
    if (!this.library) {
      this.keepInMemory(calibration, sourceName);
      return true;
    }
    return this.change(() => this.library!.saveCalibration(calibration, sourceName), 'зберегти калібрування');
  }

  /** A library call, then a re-read; an error goes to the player's line with «Бібліотека: не вдалося {what}». */
  private async change(call: () => Promise<unknown>, what: string): Promise<boolean> {
    try {
      await call();
    } catch (e) {
      this.player.error.set(`Бібліотека: не вдалося ${what}: ${message(e)}`);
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
        const { activeId, items } = await this.library.banduras();
        next = activeId && items.length ? { activeId, banduras: items, empty: false } : EMPTY;
      } catch (e) {
        if (n === this.reads) this.player.error.set(`Бібліотека: не вдалося прочитати бандуру: ${message(e)}`);
        return;
      }
    }
    if (n === this.reads) this.apply(next);
  }

  /** «Бандура N»: N = count + 1, skipping names already taken (`add()`, and the wizard's default name). */
  newName(): string {
    const taken = new Set(this.banduras().map((b) => b.def.name));
    let n = this.banduras().length + 1;
    while (taken.has(`Бандура ${n}`)) n++;
    return `Бандура ${n}`;
  }

  private keepInMemory(calibration: RecordingCalibration, sourceName: string): void {
    const s = this.state();
    const own = s.banduras.find((b) => b.def.id === calibration.instrumentId);
    if (!own) return;
    const info: CalibrationInfo = { id: globalThis.crypto.randomUUID(), instrumentId: own.def.id, createdAt: Date.now(), sourceName };
    const stored: StoredCalibration = { ...info, calibration };
    const item: BanduraState = { ...own, current: stored, history: [{ ...stored, fits: true }, ...own.history] };
    this.apply({ ...s, banduras: s.banduras.map((b) => (b === own ? item : b)) });
  }

  private apply(next: State): void {
    this.state.set(next);
    const instrument = this.instrument();
    if (!sameInstrument(instrument, this.player.instrument())) this.player.setInstrument(instrument);
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
