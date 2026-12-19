import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import {
  emptyRow,
  watchTake,
  wizardBandura,
  wizardTable,
  type Prior,
  type RowTake,
  type WizardRow,
} from '../../core/bandura-wizard';
import { equalTemperedHz, MY_BANDURA, STRING_COUNT, type InstrumentDef } from '../../core/instrument';
import { meterFraction, RecordingError, type InputDevice, type RecordingSession } from '../../core/recording';
import { InstrumentSession } from '../instrument/instrument-session';
import { stringsLabel } from '../pages/instruments/wording';
import { startErrorText } from '../recording/names';
import { PlayerSession } from '../session/player-session';
import type { Take } from '../transcription/audio-file';
import { RecordingRecognizer } from '../transcription/recording-recognizer';
import { Confirm } from '../ui/confirm/confirm';
import { WIZARD_IO } from './wizard-io';

/** How the wizard was opened: «+ Додати бандуру», no banduras at all (W5), «(Пере)калібрувати» (W4; with the recorder's take, W9). */
export type WizardStart =
  | { readonly kind: 'new' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'recalibrate'; readonly id: string; readonly take?: Take };

export type WizardMode = { readonly kind: 'new' } | { readonly kind: 'empty' } | { readonly kind: 'recalibrate'; readonly id: string };
export type WizardStep = 1 | 2 | 3;

/**
 * The take panel: starting = «Вмикаю мікрофон…»; pluck = «Щипніть…» (the audio context runs, X2); listening = a pluck
 * was heard, «Слухаю…»; measuring = the DSP worker measures the take; filling = a 1 → 21 take is measured, «Обробляю…».
 */
export type TakePhase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'starting' | 'pluck' | 'listening' | 'measuring'; readonly order: number }
  | { readonly kind: 'filling'; readonly source: string };

/** A table row as the dialog shows it: core's row, 'measuring' while its take runs. */
export type WizardStringRow = Omit<WizardRow, 'state'> & { readonly state: WizardRow['state'] | 'measuring' };

/** The banner after «Заповнити з запису» (W9). */
export interface FillReport {
  readonly source: string;
  readonly measured: number;
  /** `calibrateStrings` problems (Ukrainian), e.g. too few plucks. */
  readonly problems: readonly string[];
}

/** W6: whole semitones; the range is a UX choice of the wireframe. */
export const TRANSPOSITION_MIN = -12;
export const TRANSPOSITION_MAX = 12;
export const DEFAULT_TRANSPOSITION = -3;
/** The name the wizard proposes when there is no bandura at all (W5). */
export const FIRST_BANDURA_NAME = 'Моя бандура';
/** Calibration source in history unless the rows came from one file untouched (X8). */
export const WIZARD_SOURCE = 'Майстер';

const IDLE: TakePhase = { kind: 'idle' };
/** How often a running take's level is read (pluck watch + meter). */
const POLL_MS = 50;

interface LiveTake {
  readonly session: RecordingSession;
  readonly order: number;
  readonly prior: Prior;
  readonly transposition: number;
  readonly timer: ReturnType<typeof setInterval>;
}

/**
 * The bandura wizard (BV-14, story BV-33): name → one take per string → notes → save. Provided by the wizard dialog,
 * not in root (X6): the microphone, the takes and every result die with the dialog. How it works:
 *
 *   state       mode, step, name, T, manual notes, one take per string (`RowTake`), selected row, device. The table
 *               itself is core/bandura-wizard `wizardTable` (note, source, state, reference, prior, problems) — derived,
 *               never stored; `rows` overlays 'measuring' on the row whose take runs.
 *   open(start) new: «Бандура N» (InstrumentSession.newName), T −3. empty (W5): «Моя бандура», cannot be cancelled.
 *               recalibrate(id): the stored bandura's name and T, all 21 rows unrecorded; with a take (W9, the
 *               recorder's button) it starts on step 2 filled from that take.
 *   record()    the selected row (step 2): playback paused, microphone opened (WIZARD_IO → core/recording); «Щипніть»
 *               once it runs; level read every 50 ms into core `watchTake` → stops 1.6 s after the pluck or after 6 s
 *               (W14); the take goes to the DSP worker (`measure-string`) around the row's prior (X1). An ok take
 *               selects the next unmeasured row below (no auto-start); a failed one stays selected. Any row can be
 *               re-recorded; only its take changes. The device locks with the first take (X6) and the list is read
 *               again (labels appear after permission).
 *   fill        «Заповнити з запису 1 → 21» from a file (RecordingRecognizer.pickFile) or the recorder's last take:
 *               the `calibrate` job → every accepted row gets its take, the rest are unrecorded; asks first when it
 *               would replace measured rows.
 *   restart()   asks, drops all takes, unlocks the device, back to step 1; name, T and hand-set notes stay.
 *   save()      core `wizardBandura` (def + calibration, W3 / W10 / X4) → InstrumentSession.saveBandura (one
 *               transaction, X5). Source «Майстер», or the file name when filled from one take and nothing was
 *               re-recorded (X8). Returns the bandura's id (W7: the dialog shows its tab).
 *   release()   stops a running take and drops any result still in flight; the dialog calls it on close, and it
 *               runs on destroy (route change).
 *   confirmClose()  W15: with measured strings asks «Закрити майстер?»; never closes in the empty mode.
 * Texts are Ukrainian; questions go through the shared Confirm dialog.
 */
@Injectable()
export class BanduraWizard {
  private readonly io = inject(WIZARD_IO);
  private readonly instruments = inject(InstrumentSession);
  private readonly player = inject(PlayerSession);
  private readonly recognizer = inject(RecordingRecognizer);
  private readonly confirm = inject(Confirm);

  private readonly modeState = signal<WizardMode>({ kind: 'new' });
  private readonly stored = signal<InstrumentDef | null>(null);
  private readonly stepState = signal<WizardStep>(1);
  private readonly nameState = signal('');
  private readonly transpositionState = signal(DEFAULT_TRANSPOSITION);
  private readonly manual = signal<readonly (number | null)[]>(emptyRow());
  private readonly takes = signal<readonly (RowTake | null)[]>(emptyRow());
  private readonly selectedState = signal(1);
  private readonly phaseState = signal<TakePhase>(IDLE);
  private readonly devicesState = signal<readonly InputDevice[]>([]);
  private readonly deviceIdState = signal('');
  private readonly lockedState = signal(false);
  private readonly errorState = signal<string | null>(null);
  private readonly fillState = signal<FillReport | null>(null);
  private readonly savingState = signal(false);

  private live: LiveTake | null = null;
  /** Bumped by release(): a result of an older take / fill is dropped. */
  private generation = 0;
  private peak = 0;
  private rerecordedAfterFill = false;

  readonly mode = this.modeState.asReadonly();
  readonly step = this.stepState.asReadonly();
  readonly name = this.nameState.asReadonly();
  readonly transposition = this.transpositionState.asReadonly();
  /** Microphones; labels are empty until permission was granted once (the dialog shows «Мікрофон N»). */
  readonly devices = this.devicesState.asReadonly();
  /** '' = the system default. */
  readonly deviceId = this.deviceIdState.asReadonly();
  /** After the first take (X6); «Почати спочатку» unlocks it. */
  readonly deviceLocked = this.lockedState.asReadonly();
  /** The row «Записати» records (order 1…21). */
  readonly selected = this.selectedState.asReadonly();
  readonly phase = this.phaseState.asReadonly();
  /** Microphone, DSP or save errors (Ukrainian); cleared by the next action. */
  readonly error = this.errorState.asReadonly();
  readonly fillReport = this.fillState.asReadonly();

  private readonly table = computed(() =>
    wizardTable({ stored: this.stored(), transposition: this.transpositionState(), manual: this.manual(), takes: this.takes() }),
  );
  readonly rows = computed<readonly WizardStringRow[]>(() => {
    const p = this.phaseState();
    const order = 'order' in p ? p.order : null;
    return this.table().rows.map((r) => (r.order === order ? { ...r, state: 'measuring' as const } : r));
  });
  /** `checkNotes` of the note column (W8): «Зберегти» stays disabled while there is one. */
  readonly problems = computed(() => this.table().problems);
  /** Rows ok or ⚠ (X4 does not block). */
  readonly measured = computed(() => this.table().measured);
  /** Recalibration (W11): changed notes / transposition vs the stored bandura; null for a new one. */
  readonly changed = computed(() => this.table().changed);
  readonly busy = computed(() => this.phaseState().kind !== 'idle' || this.savingState());
  readonly saving = this.savingState.asReadonly();
  /** Not in the empty mode (W5): no ×, no «Скасувати», Escape does nothing. */
  readonly cancellable = computed(() => this.modeState().kind !== 'empty');
  /** «Останній запис» of the fill menu; null hides it. */
  readonly lastTakeName = computed(() => this.recognizer.lastTake()?.fileName ?? null);
  /** «Далі»: step 1 needs a name; step 2 all 21 rows measured (✓ or ⚠). */
  readonly canNext = computed(() => {
    const step = this.stepState();
    if (step === 1) return this.nameState().trim() !== '';
    return step === 2 && this.measured() === STRING_COUNT && !this.busy();
  });
  readonly canSave = computed(
    () => this.stepState() === 3 && this.measured() === STRING_COUNT && !this.problems().length && this.nameState().trim() !== '' && !this.busy(),
  );

  constructor() {
    void this.refreshDevices();
    inject(DestroyRef).onDestroy(() => this.release());
  }

  /** Starts over for a new opening of the dialog. */
  async open(start: WizardStart): Promise<void> {
    this.release();
    await this.instruments.ready;
    this.takes.set(emptyRow());
    this.manual.set(emptyRow());
    this.stepState.set(1);
    this.selectedState.set(1);
    this.errorState.set(null);
    this.fillState.set(null);
    this.lockedState.set(false);
    this.rerecordedAfterFill = false;
    if (start.kind === 'recalibrate') {
      const def = this.instruments.banduras().find((b) => b.def.id === start.id)?.def;
      if (def) {
        this.modeState.set({ kind: 'recalibrate', id: def.id });
        this.stored.set(def);
        this.nameState.set(def.name);
        this.transpositionState.set(def.transposition);
        if (start.take) {
          this.stepState.set(2);
          await this.fill(start.take);
        }
        return;
      }
      this.errorState.set('Бандуру не знайдено — можна додати нову.');
    }
    const empty = start.kind === 'empty';
    this.modeState.set(empty ? { kind: 'empty' } : { kind: 'new' });
    this.stored.set(null);
    this.nameState.set(empty ? FIRST_BANDURA_NAME : this.instruments.newName());
    this.transpositionState.set(DEFAULT_TRANSPOSITION);
  }

  setName(name: string): void {
    this.nameState.set(name);
  }

  /** Whole semitones, clamped to −12…+12. Takes stay; rows whose prior moved > 600 cents are marked (X7). */
  setTransposition(t: number): void {
    if (this.busy() || !Number.isFinite(t)) return;
    this.transpositionState.set(Math.min(TRANSPOSITION_MAX, Math.max(TRANSPOSITION_MIN, Math.round(t))));
  }

  /** Ignored once locked (X6). */
  setDevice(deviceId: string): void {
    if (!this.lockedState()) this.deviceIdState.set(deviceId);
  }

  next(): void {
    if (this.canNext()) this.stepState.update((s) => (s < 3 ? ((s + 1) as WizardStep) : s));
  }

  back(): void {
    if (!this.busy()) this.stepState.update((s) => (s > 1 ? ((s - 1) as WizardStep) : s));
  }

  select(order: number): void {
    if (!this.busy() && Number.isInteger(order) && order >= 1 && order <= STRING_COUNT) this.selectedState.set(order);
  }

  /** W8: the row's note by hand; null (or its own suggestion / expected note) = back to automatic. */
  setNote(order: number, writtenMidi: number | null): void {
    if (this.savingState() || order < 1 || order > STRING_COUNT) return;
    const auto = this.table().rows[order - 1].autoNote;
    const value = writtenMidi === null || writtenMidi === auto ? null : Math.round(writtenMidi);
    this.manual.update((m) => m.map((v, i) => (i === order - 1 ? value : v)));
  }

  /** «Записати»: one take of the selected row (step 2). */
  async record(): Promise<void> {
    if (this.stepState() !== 2 || this.busy()) return;
    const order = this.selectedState();
    const row = this.table().rows[order - 1];
    const transposition = this.transpositionState();
    const generation = this.generation;
    this.errorState.set(null);
    this.player.pause();
    this.phaseState.set({ kind: 'starting', order });
    let session: RecordingSession;
    try {
      session = await this.io.startRecording({
        deviceId: this.deviceIdState() || undefined,
        onLost: () => {
          if (this.live?.session !== session) return;
          this.release();
          this.errorState.set('Мікрофон відключено. Підключіть його й запишіть струну ще раз.');
        },
      });
    } catch (e) {
      if (generation !== this.generation) return;
      this.errorState.set(startErrorText(e instanceof RecordingError ? e.kind : 'other'));
      this.phaseState.set(IDLE);
      return;
    }
    if (generation !== this.generation) {
      session.cancel();
      return;
    }
    this.lockedState.set(true);
    void this.refreshDevices();
    this.peak = 0;
    const watch = watchTake();
    const timer = setInterval(() => {
      const { peak } = session.level();
      this.peak = peak;
      const status = watch.feed(session.elapsed(), peak);
      if (status === 'stop') void this.finishTake();
      else if (status === 'listening' && this.phaseState().kind === 'pluck') this.phaseState.set({ kind: 'listening', order });
    }, POLL_MS);
    this.live = { session, order, prior: row.prior, transposition, timer };
    this.phaseState.set({ kind: 'pluck', order });
  }

  /** «Зупинити»: ends the running take now and measures it. */
  stop(): void {
    const kind = this.phaseState().kind;
    if (kind === 'pluck' || kind === 'listening') void this.finishTake();
  }

  /** «Заповнити з запису» → «Відкрити файл…». */
  async fillFromFile(): Promise<void> {
    if (this.stepState() !== 2 || this.busy() || !(await this.confirmReplace())) return;
    this.errorState.set(null);
    let take: Take | null;
    try {
      take = await this.recognizer.pickFile('calibration');
    } catch (e) {
      this.errorState.set(message(e)); // shown in the dialog, not on the page behind it
      return;
    }
    if (take) await this.fill(take);
  }

  /** «Заповнити з запису» → «Останній запис» (the recorder's last take). */
  async fillFromLastTake(): Promise<void> {
    const take = this.recognizer.lastTake();
    if (!take || this.stepState() !== 2 || this.busy() || !(await this.confirmReplace())) return;
    await this.fill(take);
  }

  /** «Почати спочатку» (X6). False when the user said no. */
  async restart(): Promise<boolean> {
    const ok = await this.confirm.ask({
      title: 'Почати спочатку?',
      detail: 'Виміряні струни буде втрачено. Назва, стрій і ноти, задані вручну, лишаться; мікрофон можна буде змінити.',
      ok: 'Почати спочатку',
    });
    if (!ok) return false;
    this.release();
    this.takes.set(emptyRow());
    this.lockedState.set(false);
    this.fillState.set(null);
    this.rerecordedAfterFill = false;
    this.errorState.set(null);
    this.selectedState.set(1);
    this.stepState.set(1);
    return true;
  }

  /** W15: may the dialog close? Asks when strings were measured; never in the empty mode. Releases the mic on yes. */
  async confirmClose(): Promise<boolean> {
    if (!this.cancellable()) return false;
    const n = this.measured();
    if (n > 0) {
      const ok = await this.confirm.ask({ title: 'Закрити майстер?', detail: `Виміряне буде втрачено (${stringsLabel(n)}).`, ok: 'Закрити' });
      if (!ok) return false;
    }
    this.release();
    return true;
  }

  /** «Зберегти»: the bandura and its calibration in one transaction. Its id, or null (error in `error`). */
  async save(): Promise<string | null> {
    if (!this.canSave()) return null;
    this.errorState.set(null);
    const input = { stored: this.stored(), transposition: this.transpositionState(), manual: this.manual(), takes: this.takes() };
    let built: ReturnType<typeof wizardBandura>;
    try {
      built = wizardBandura(input, this.table(), globalThis.crypto.randomUUID(), this.nameState());
    } catch (e) {
      this.errorState.set(`Не вдалося зберегти: ${message(e)}`);
      return null;
    }
    const fill = this.fillState();
    const source = fill && !this.rerecordedAfterFill ? fill.source : WIZARD_SOURCE;
    this.savingState.set(true);
    try {
      if (!(await this.instruments.saveBandura(built.def, built.calibration, source))) {
        this.errorState.set(this.player.error() ?? 'Не вдалося зберегти бандуру.');
        return null;
      }
      return built.def.id;
    } finally {
      this.savingState.set(false);
    }
  }

  /** The running take's meter position, 0..1 (dB scale). Not a signal: read it per frame. */
  level(): number {
    return this.live ? meterFraction(this.peak) : 0;
  }

  /** Stops a running take (the microphone is released) and drops results still in flight. */
  release(): void {
    this.generation++;
    const live = this.live;
    this.live = null;
    if (live) {
      clearInterval(live.timer);
      live.session.cancel();
    }
    this.peak = 0;
    if (this.phaseState().kind !== 'idle') this.phaseState.set(IDLE);
  }

  private async finishTake(): Promise<void> {
    const live = this.live;
    if (!live) return;
    this.live = null;
    clearInterval(live.timer);
    const generation = this.generation;
    this.phaseState.set({ kind: 'measuring', order: live.order });
    try {
      const recording = await live.session.stop();
      if (generation !== this.generation) return;
      const result = await this.io.measureString(recording.samples, recording.sampleRate, live.prior.hz, live.prior.searchCents);
      if (generation !== this.generation) return;
      this.takes.update((t) => t.map((v, i) => (i === live.order - 1 ? { result, transposition: live.transposition } : v)));
      if (this.fillState()) this.rerecordedAfterFill = true;
      if (result.kind === 'ok') this.selectNextAfter(live.order);
    } catch (e) {
      if (generation === this.generation) this.errorState.set(`Не вдалося виміряти струну: ${message(e)}`);
    } finally {
      if (generation === this.generation) {
        this.peak = 0;
        this.phaseState.set(IDLE);
      }
    }
  }

  /** The `calibrate` job on a 1 → 21 take; its accepted rows replace every take (W9). */
  private async fill(take: Take): Promise<void> {
    const generation = this.generation;
    const transposition = this.transpositionState();
    this.errorState.set(null);
    this.phaseState.set({ kind: 'filling', source: take.fileName });
    try {
      const { result, strings } = await this.io.calibrate(take.samples, take.sampleRate, this.fillDef());
      if (generation !== this.generation) return;
      this.takes.set(strings.map((m) => (m ? { result: m, transposition } : null)));
      this.fillState.set({ source: take.fileName, measured: strings.filter(Boolean).length, problems: result.problems });
      this.rerecordedAfterFill = false;
      this.selectedState.set(this.table().rows.find((r) => !isMeasured(r))?.order ?? 1);
    } catch (e) {
      if (generation === this.generation) this.errorState.set(`Не вдалося виміряти запис: ${message(e)}`);
    } finally {
      if (generation === this.generation) this.phaseState.set(IDLE);
    }
  }

  /**
   * What the one-take job searches around (±150 cents of each referenceHz): the stored bandura at its own T, else the
   * expected notes (stored / layout) equal-tempered at the wizard's T. Hand-set notes are not used: they may repeat.
   */
  private fillDef(): InstrumentDef {
    const stored = this.stored();
    const t = this.transpositionState();
    if (stored && stored.transposition === t) return stored;
    const base = stored ?? MY_BANDURA;
    return {
      id: base.id,
      name: this.nameState().trim() || base.name,
      transposition: t,
      strings: base.strings.map((s) => ({ ...s, referenceHz: equalTemperedHz(s.writtenMidi, t) })),
    };
  }

  private async confirmReplace(): Promise<boolean> {
    const n = this.measured();
    return (
      n === 0 ||
      this.confirm.ask({ title: 'Заповнити всі струни з запису?', detail: `Виміряне зараз (${stringsLabel(n)}) буде замінено.`, ok: 'Заповнити' })
    );
  }

  /** After an ok take: the next unmeasured row below, else the first unmeasured one; all measured → stays. */
  private selectNextAfter(order: number): void {
    const rows = this.table().rows;
    const next = rows.find((r) => r.order > order && !isMeasured(r)) ?? rows.find((r) => !isMeasured(r));
    if (next) this.selectedState.set(next.order);
  }

  private async refreshDevices(): Promise<void> {
    try {
      this.devicesState.set(await this.io.listInputs());
    } catch {
      this.devicesState.set([]);
    }
  }
}

const isMeasured = (r: WizardRow) => r.state === 'ok' || r.state === 'retune-warning';

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
