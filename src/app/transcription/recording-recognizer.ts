import { Injectable, computed, inject, signal } from '@angular/core';
import type { RecordingRef } from '../../core/library';
import type { CalibrationResult, TranscribePhase } from '../../core/recognition/recording';
import type { Score } from '../../core/score';
import { InstrumentSession } from '../instrument/instrument-session';
import { LibrarySession } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { decodeAudioFile, type Take } from './audio-file';
import { isDspCancelled, runCalibration, runTranscription } from './dsp/dsp-client';

export type { Take } from './audio-file';

/** A calibration take measured but not saved yet: the panel shows its table, «Зберегти» keeps it. */
export interface PendingCalibration {
  readonly fileName: string;
  /** The bandura it was measured on, and its name then. */
  readonly instrumentId: string;
  readonly name: string;
  readonly result: CalibrationResult;
}

export const NO_CALIBRATION_TEXT =
  'Струни активної бандури ще не відкалібровано. На сторінці «Інструменти» відкрийте «⋯» її вкладки → «Калібрувати»: запишіть або відкрийте запис струн 1 → 21 (по одному щипку, пауза ≈ 3 с) і збережіть.';

/** How a dialog job (`openRecording`) ended. Nothing is loaded or saved: the caller decides. */
export type RecordingResult =
  /** The file dialog was closed without a file. */
  | { readonly kind: 'picked-none' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ok'; readonly score: Score; readonly title: string; readonly recording: RecordingRef };

/** 'picking' = the file dialog is open; 'running' = a file was chosen (decoding, transcribing). */
export type JobPhase = 'idle' | 'picking' | 'running';

const PHASE_TEXT: Record<TranscribePhase, string> = { spectrum: 'спектр', attacks: 'атаки', notes: 'ноти' };

/**
 * F15 in the app: a recording → notes. How it works:
 *   takes        the last take of «Запис» (app/recording, `lastTake`) or an audio file («Відкрити запис…»: Electron dialog
 *                in main → bytes + path; in a browser a file input) → audio-file.ts → mono PCM
 *   panel        `openPanel(instrumentId?)` opens the calibration dialog for `panelTarget` (null = the active bandura;
 *                the recorder row and the «Інструменти» page open it, I3); `panelBandura` = that bandura, or the active
 *                one once it is gone.
 *   calibrate    take of strings 1 → 21 + the panel bandura's def → dsp/ (Web Worker: core/recognition/recording
 *                calibrateStrings, against each string's referenceHz) → `pending` {fileName, instrumentId, name, result}
 *                (table: Hz, cents vs the reference, problems) → `saveCalibration` → InstrumentSession.saveCalibration:
 *                stored for the bandura it was measured on, becomes its current calibration; the synth plays its Hz
 *                only if that bandura is active (D32).
 *                `pending` is derived: shown only while its bandura is in InstrumentSession.banduras, so deleting the
 *                bandura (InstrumentSession.remove) drops it without a call back into this service (no DI cycle).
 *   transcribe   take + the active bandura's def and calibration (InstrumentSession — the one owner, critic #2) → dsp/
 *                (transcribeRecording, AbortSignal for `cancel`) → Score (source 'recording', tempo 60) + a reference
 *                to the audio file (name, path, rate, length; no audio stored). Two callers:
 *                  `openRecording`  the «Відкрити» dialog (app/open OpenFlow): pick → transcribe → `RecordingResult`;
 *                                   OpenFlow loads and / or saves it
 *                  `transcribe`     the recorder row's «Розпізнати»: → player → library; no calibration →
 *                                   `NO_CALIBRATION_TEXT` in the player's error line
 *   cancel       terminates the DSP worker; the job ends as 'cancelled', a late result is dropped
 * One job at a time (`busy` — set before the file dialog opens —, `phase`, `progressText`). Calibration errors go
 * to PlayerSession.error like the rest.
 */
@Injectable({ providedIn: 'root' })
export class RecordingRecognizer {
  private readonly session = inject(PlayerSession);
  private readonly librarySession = inject(LibrarySession);
  private readonly instruments = inject(InstrumentSession);
  private readonly desktop = window.banduraDesktop;

  private readonly measured = signal<PendingCalibration | null>(null);
  /** The measured, unsaved calibration; null once its bandura is deleted. */
  readonly pending = computed(() => {
    const p = this.measured();
    return p && this.instruments.banduras().some((b) => b.def.id === p.instrumentId) ? p : null;
  });
  /** The newest take of «Запис» in this session (kept in memory). */
  readonly lastTake = signal<Take | null>(null);
  /** The calibration panel shows itself when this turns true (also from the recorder row). */
  readonly panelOpen = signal(false);
  /** The bandura the panel calibrates; null = the active one. */
  readonly panelTarget = signal<string | null>(null);
  /** The panel's bandura: the target, or the active one when there is none or it is gone. */
  readonly panelBandura = computed(() => this.instruments.bandura(this.panelTarget()));
  readonly busy = signal<'calibrate' | 'transcribe' | null>(null);
  /** Of a transcription job; a calibration stays 'idle'. */
  readonly phase = signal<JobPhase>('idle');
  private cancelRequested = false;
  private abort: AbortController | null = null;
  private readonly progress = signal<{ phase: TranscribePhase; fraction: number } | null>(null);
  readonly progressText = computed(() => {
    const b = this.busy();
    if (!b) return '';
    if (b === 'calibrate') return 'Вимірюю струни…';
    if (this.phase() === 'picking') return 'Вибір файлу…';
    const p = this.progress();
    return p ? `Розпізнаю: ${PHASE_TEXT[p.phase]}, ${Math.round(p.fraction * 100)}%` : 'Розпізнаю…';
  });

  /** Opens the calibration panel for a bandura (default: the active one). */
  openPanel(instrumentId?: string): void {
    this.panelTarget.set(instrumentId ?? null);
    this.panelOpen.set(true);
  }

  /** Picks an audio file (Electron dialog or browser file input); null = cancelled. Errors → player error line. */
  async pickFile(purpose: 'calibration' | 'recording'): Promise<Take | null> {
    try {
      const file = await this.pickBytes(purpose);
      return file ? await decodeAudioFile(file.bytes, file.fileName, file.path) : null;
    } catch (e) {
      this.session.error.set(`Не вдалося відкрити запис: ${message(e)}`);
      return null;
    }
  }

  /** Measures a take of strings 1 → 21 on the panel's bandura; the result waits in `pending` for «Зберегти». */
  async calibrate(take: Take): Promise<void> {
    if (this.busy()) return;
    this.busy.set('calibrate');
    this.measured.set(null);
    try {
      await this.instruments.ready;
      const { def } = this.panelBandura();
      const { result, seconds } = await runCalibration(take.samples, take.sampleRate, def);
      console.info(
        `[recording] калібрування «${take.fileName}»: ${result.problems.length ? `помилки ${result.problems.length}` : 'ок'}, ` +
          `струн ${result.strings.filter((s) => s.ok).length}/${result.strings.length}, ${seconds} с на ${take.duration.toFixed(1)} с`,
      );
      this.measured.set({ fileName: take.fileName, instrumentId: def.id, name: def.name, result });
    } catch (e) {
      this.session.error.set(`Калібрування не вдалося: ${message(e)}`);
    } finally {
      this.busy.set(null);
    }
  }

  /** Keeps the pending calibration (if accepted) for the bandura it was measured on; it becomes that bandura's active one. */
  async saveCalibration(): Promise<boolean> {
    const p = this.pending();
    const calibration = p?.result.calibration;
    if (!p || !calibration) return false;
    if (!(await this.instruments.saveCalibration(calibration, p.fileName))) return false;
    if (this.measured() === p) this.measured.set(null);
    return true;
  }

  discardPending(): void {
    this.measured.set(null);
  }

  /** Drops the pending calibration if it was measured on this bandura. */
  discardPendingFor(instrumentId: string): void {
    if (this.measured()?.instrumentId === instrumentId) this.measured.set(null);
  }

  /**
   * «Запис…» of the «Відкрити» dialog: pick a file (`phase` 'picking', `busy` already set, so a second start is
   * refused), then transcribe it ('running'). Nothing is loaded or saved: OpenFlow decides (O4 / O7).
   */
  async openRecording(): Promise<RecordingResult> {
    const refused = this.refusal();
    if (refused) return refused;
    this.busy.set('transcribe');
    this.phase.set('picking');
    this.progress.set(null);
    this.cancelRequested = false;
    try {
      await this.instruments.ready;
      if (!this.instruments.calibration()) return { kind: 'failed', message: NO_CALIBRATION_TEXT };
      let file: PickedAudio | null;
      try {
        file = await this.pickBytes('recording');
      } catch (e) {
        return { kind: 'failed', message: `Не вдалося відкрити запис: ${message(e)}` };
      }
      if (!file) return { kind: 'picked-none' };
      this.phase.set('running');
      if (this.cancelRequested) return { kind: 'cancelled' };
      const take = await decodeAudioFile(file.bytes, file.fileName, file.path).catch((e: unknown) => {
        throw new Error(`Не вдалося відкрити запис: ${message(e)}`);
      });
      return await this.recognize(take);
    } catch (e) {
      return { kind: 'failed', message: message(e) };
    } finally {
      this.end();
    }
  }

  /** «Розпізнати» (recorder row): take → notes → player → library. Errors go to the player's error line. */
  async transcribe(take: Take): Promise<void> {
    if (this.busy()) return;
    await this.instruments.ready;
    if (!this.instruments.calibration()) {
      this.session.error.set(NO_CALIBRATION_TEXT);
      return;
    }
    this.busy.set('transcribe');
    this.phase.set('running');
    this.progress.set(null);
    this.cancelRequested = false;
    let result: RecordingResult;
    try {
      result = await this.recognize(take);
    } finally {
      this.end();
    }
    if (result.kind === 'failed') this.session.error.set(result.message);
    if (result.kind !== 'ok') return;
    this.session.load(result.title, result.score);
    await this.librarySession.keep(result.score, result.title, { recording: result.recording });
  }

  /**
   * Stops the running transcription: the DSP worker is terminated and the job ends as 'cancelled' (no error line).
   * A result that arrives after it is dropped. No-op without a job.
   */
  cancel(): void {
    if (this.busy() !== 'transcribe') return;
    this.cancelRequested = true;
    this.abort?.abort();
  }

  /** Why a job cannot start now, or null. */
  private refusal(): RecordingResult | null {
    const b = this.busy();
    if (!b) return null;
    return { kind: 'failed', message: b === 'calibrate' ? 'Йде калібрування.' : 'Розпізнавання вже триває.' };
  }

  /** The DSP part of a job (`busy` is set by the caller). Errors → 'failed'; a cancel → 'cancelled'. */
  private async recognize(take: Take): Promise<RecordingResult> {
    const def = this.instruments.def();
    const active = this.instruments.calibration();
    if (!active) return { kind: 'failed', message: NO_CALIBRATION_TEXT };
    if (this.cancelRequested) return { kind: 'cancelled' };
    const abort = new AbortController();
    this.abort = abort;
    try {
      const title = take.fileName.replace(/\.[^.]+$/, '') || take.fileName;
      const { result, seconds } = await runTranscription(
        take.samples,
        take.sampleRate,
        def,
        active.calibration,
        title,
        (phase, fraction) => this.progress.set({ phase, fraction }),
        abort.signal,
      );
      if (this.cancelRequested) return { kind: 'cancelled' }; // late cancel: the result is dropped
      console.info(
        `[recording] розпізнано «${take.fileName}»: нот ${result.score.notes.length} (стартів ${result.onsets}), ` +
          `${seconds} с на ${result.audioSeconds.toFixed(1)} с аудіо`,
      );
      const recording: RecordingRef = { fileName: take.fileName, ...(take.path ? { path: take.path } : {}), sampleRate: take.sampleRate, duration: take.duration };
      return { kind: 'ok', score: result.score, title, recording };
    } catch (e) {
      if (isDspCancelled(e) || this.cancelRequested) return { kind: 'cancelled' };
      return { kind: 'failed', message: `Не вдалося розпізнати запис: ${message(e)}` };
    } finally {
      this.abort = null;
    }
  }

  private end(): void {
    this.busy.set(null);
    this.phase.set('idle');
    this.progress.set(null);
    this.cancelRequested = false;
  }

  /** Electron dialog in main (bytes + path) or a browser file input; null = nothing chosen. */
  private async pickBytes(purpose: 'calibration' | 'recording'): Promise<PickedAudio | null> {
    if (this.desktop) {
      const f = await this.desktop.openAudioFile(purpose);
      return f ? { bytes: ownBuffer(f.bytes), fileName: f.fileName, path: f.path } : null;
    }
    const file = await browserPick();
    return file ? { bytes: await file.arrayBuffer(), fileName: file.name } : null;
  }
}

interface PickedAudio {
  readonly bytes: ArrayBuffer;
  readonly fileName: string;
  readonly path?: string;
}

/** A file input clicked from code (the click is still inside the user's gesture). null = nothing chosen. */
function browserPick(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.wav,.flac,.mp3,.ogg,.m4a,audio/*';
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}

/** IPC bytes may be a view into a bigger buffer. */
function ownBuffer(b: Uint8Array): ArrayBuffer {
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
