import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { STRING_COUNT, tunerTargets, type InstrumentDef, type TunerTarget } from '../../../../core/instrument';
import { RecordingError, type InputDevice, type ListeningSession } from '../../../../core/recording';
import { createTuner, PITCH_SETTINGS, TRACK_SETTINGS, type Tuner, type TunerMode, type TunerReading } from '../../../../core/tuner';
import { startErrorText } from '../../../recording/names';
import { PlayerSession } from '../../../session/player-session';
import { TUNER_IO } from './tuner-io';

/** starting = the microphone is being opened; listening = chunks go to the tuner. */
export type TunerPhase = 'idle' | 'starting' | 'listening';

/** `level` when nothing is heard / not listening (core's floor). */
export const SILENT_DB: number = TRACK_SETTINGS.LEVEL_FLOOR_DB;
/** «Чую…» from here up: the estimator's own RMS gate (−60 dBFS); below it nothing can be read, so «Тихо» (T13). */
export const HEARING_DB = 20 * Math.log10(PITCH_SETTINGS.minRms);
/** T15: the device went away while listening. */
export const LOST_TEXT = 'Мікрофон відключено.';

const AUTO: TunerMode = { kind: 'auto' };

/**
 * The tuner card's microphone and reading (BV-16, plan T15 / T16 / T18). Provided by the tuner component, not in
 * root (X6): the microphone dies with the card. Lifecycle:
 *
 *   idle ──start()──► starting ──mic open──► listening ──stop() / destroy / suspend(true) / device lost──► idle
 *                         └── start error ──► idle + `error` (startErrorText)
 *   start()        nothing is opened before it, and it does nothing before `setBandura` or while suspended. Pauses
 *                  playback, opens TUNER_IO `startListening` on `deviceId` ('' = system default), then a core tuner at
 *                  the session's rate. The device list is read again after every successful start (labels appear
 *                  after permission).
 *   chunks         each capture chunk → tuner.push → `reading` and `level` set at once (no rAF throttle, critic #12:
 *                  zoneless change detection coalesces). `held` (T11) is core's; it is passed through as is.
 *   generation     bumped by every stop: a start that resolves after stop / destroy / suspend / device change is
 *                  stopped at once, and callbacks of an older session are ignored (critic #10).
 *   setDevice(id)  T16: while starting or listening = stop + start on the new device.
 *   setBandura     T18: another bandura's targets at once; mode and the manual string are kept; reading restarts.
 *   setMode        «Авто» / a string («Вручну»); reading restarts.
 *   suspend(on)    the bandura wizard is open (it needs the microphone): stops, refuses start() while on, and does
 *                  NOT start again when it goes off (T15).
 *   stop()         «Зупинити»: microphone released, reading cleared (T11: a held reading lasts until here).
 */
@Injectable()
export class TunerListener {
  private readonly io = inject(TUNER_IO);
  private readonly player = inject(PlayerSession);

  private readonly phaseState = signal<TunerPhase>('idle');
  private readonly errorState = signal<string | null>(null);
  private readonly devicesState = signal<readonly InputDevice[]>([]);
  private readonly deviceIdState = signal('');
  private readonly modeState = signal<TunerMode>(AUTO);
  private readonly targetsState = signal<readonly TunerTarget[]>([]);
  private readonly readingState = signal<TunerReading | null>(null);
  private readonly levelState = signal(SILENT_DB);

  private live: { readonly session: ListeningSession; readonly tuner: Tuner } | null = null;
  /** Bumped by every stop: results of an older start / session are dropped. */
  private generation = 0;
  private suspended = false;

  readonly phase = this.phaseState.asReadonly();
  /** Start error or the lost device (Ukrainian); cleared by the next start(). */
  readonly error = this.errorState.asReadonly();
  /** Microphones; labels are empty until permission was granted once. */
  readonly devices = this.devicesState.asReadonly();
  /** '' = the system default. */
  readonly deviceId = this.deviceIdState.asReadonly();
  readonly mode = this.modeState.asReadonly();
  /** The bandura's strings as the tuner aims at them (core/instrument `tunerTargets`), bass → treble. */
  readonly targets = this.targetsState.asReadonly();
  /** The current reading; null when idle, before the first pluck and after setBandura / setMode. */
  readonly reading = this.readingState.asReadonly();
  /** RMS of the last 0.1 s, dBFS; SILENT_DB when not listening. */
  readonly level = this.levelState.asReadonly();
  /** Listening and loud enough to be read (level ≥ HEARING_DB): «Чую…» vs «Тихо». */
  readonly hearing = computed(() => this.phaseState() === 'listening' && this.levelState() >= HEARING_DB);

  constructor() {
    void this.refreshDevices();
    inject(DestroyRef).onDestroy(() => this.release());
  }

  /** The viewed bandura (T3 / T18). The same targets again change nothing. */
  setBandura(def: InstrumentDef): void {
    const targets = tunerTargets(def);
    if (sameTargets(targets, this.targetsState())) return;
    this.targetsState.set(targets);
    this.live?.tuner.setTargets(targets);
    this.readingState.set(null);
  }

  /** «Авто» or one string 1…21 («Вручну»); anything else is ignored. */
  setMode(mode: TunerMode): void {
    if (mode.kind === 'manual' && !(Number.isInteger(mode.order) && mode.order >= 1 && mode.order <= STRING_COUNT)) return;
    if (sameMode(mode, this.modeState())) return;
    this.modeState.set(mode);
    this.live?.tuner.setMode(mode);
    this.readingState.set(null);
  }

  /** T16: kept while the page is open; while starting or listening the microphone restarts on it. */
  setDevice(deviceId: string): void {
    if (deviceId === this.deviceIdState()) return;
    this.deviceIdState.set(deviceId);
    if (this.phaseState() === 'idle') return;
    this.release();
    void this.start();
  }

  /** «Слухати». */
  async start(): Promise<void> {
    if (this.suspended || this.phaseState() !== 'idle' || !this.targetsState().length) return;
    const generation = this.generation;
    this.errorState.set(null);
    this.player.pause();
    this.phaseState.set('starting');
    let session: ListeningSession;
    try {
      session = await this.io.startListening({
        deviceId: this.deviceIdState() || undefined,
        onSamples: (samples) => this.hear(generation, samples),
        onLost: () => this.lost(generation),
      });
    } catch (e) {
      if (generation !== this.generation) return;
      this.errorState.set(startErrorText(e instanceof RecordingError ? e.kind : 'other'));
      this.phaseState.set('idle');
      return;
    }
    if (generation !== this.generation) {
      session.stop();
      return;
    }
    this.live = { session, tuner: createTuner(session.info.sampleRate, this.targetsState(), this.modeState()) };
    this.phaseState.set('listening');
    void this.refreshDevices();
  }

  /** «Зупинити»: releases the microphone (also while starting) and clears the reading. */
  stop(): void {
    this.release();
  }

  /** On while the bandura wizard is open: stops now; start() is refused until off; off does not restart (T15). */
  suspend(on: boolean): void {
    this.suspended = on;
    if (on) this.release();
  }

  private hear(generation: number, samples: Float32Array): void {
    const tuner = this.live?.tuner;
    if (generation !== this.generation || !tuner) return;
    tuner.push(samples);
    this.readingState.set(tuner.reading());
    this.levelState.set(tuner.level());
  }

  private lost(generation: number): void {
    if (generation !== this.generation) return;
    this.release();
    this.errorState.set(LOST_TEXT);
  }

  private release(): void {
    this.generation++;
    const live = this.live;
    this.live = null;
    live?.session.stop();
    this.readingState.set(null);
    this.levelState.set(SILENT_DB);
    this.phaseState.set('idle');
  }

  private async refreshDevices(): Promise<void> {
    try {
      this.devicesState.set(await this.io.listInputs());
    } catch {
      this.devicesState.set([]);
    }
  }
}

function sameMode(a: TunerMode, b: TunerMode): boolean {
  return a.kind === 'auto' ? b.kind === 'auto' : b.kind === 'manual' && a.order === b.order;
}

function sameTargets(a: readonly TunerTarget[], b: readonly TunerTarget[]): boolean {
  return (
    a.length === b.length &&
    a.every((t, i) => t.order === b[i].order && t.name === b[i].name && t.writtenMidi === b[i].writtenMidi && t.soundingMidi === b[i].soundingMidi && t.targetHz === b[i].targetHz)
  );
}
