import { Injectable, computed, inject, signal } from '@angular/core';
import type { CalibrationResult, TranscribePhase } from '../../core/recognition/recording';
import { InstrumentSession } from '../instrument/instrument-session';
import { LibrarySession } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { decodeAudioFile, type Take } from './audio-file';
import { runCalibration, runTranscription } from './dsp/dsp-client';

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
 *                (transcribeRecording) → Score (source 'recording', tempo 60) →
 *                player → library with a reference to the audio file (name, path, rate, length; no audio stored).
 *                No calibration → `NO_CALIBRATION_TEXT` in the player's error line.
 * One job at a time (`busy`, `progressText`); errors go to PlayerSession.error like the rest.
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
  private readonly progress = signal<{ phase: TranscribePhase; fraction: number } | null>(null);
  readonly progressText = computed(() => {
    const b = this.busy();
    if (!b) return '';
    if (b === 'calibrate') return 'Вимірюю струни…';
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
      if (this.desktop) {
        const f = await this.desktop.openAudioFile(purpose);
        return f ? await decodeAudioFile(ownBuffer(f.bytes), f.fileName, f.path) : null;
      }
      const file = await browserPick();
      return file ? await decodeAudioFile(await file.arrayBuffer(), file.name) : null;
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

  /** «Відкрити запис…»: pick a file, then transcribe it. `onPicked` runs once a file was chosen (not when cancelled). */
  async openAndTranscribe(onPicked?: () => void): Promise<void> {
    if (this.busy()) return;
    await this.instruments.ready;
    if (!this.instruments.calibration()) {
      this.session.error.set(NO_CALIBRATION_TEXT);
      return;
    }
    const take = await this.pickFile('recording');
    if (!take) return;
    onPicked?.();
    await this.transcribe(take);
  }

  /** «Розпізнати»: take → notes → player → library. */
  async transcribe(take: Take): Promise<void> {
    if (this.busy()) return;
    await this.instruments.ready;
    const def = this.instruments.def();
    const active = this.instruments.calibration();
    if (!active) {
      this.session.error.set(NO_CALIBRATION_TEXT);
      return;
    }
    this.busy.set('transcribe');
    this.progress.set(null);
    try {
      const title = take.fileName.replace(/\.[^.]+$/, '') || take.fileName;
      const { result, seconds } = await runTranscription(take.samples, take.sampleRate, def, active.calibration, title, (phase, fraction) =>
        this.progress.set({ phase, fraction }),
      );
      console.info(
        `[recording] розпізнано «${take.fileName}»: нот ${result.score.notes.length} (стартів ${result.onsets}), ` +
          `${seconds} с на ${result.audioSeconds.toFixed(1)} с аудіо`,
      );
      this.session.load(title, result.score);
      await this.librarySession.keep(result.score, title, {
        recording: { fileName: take.fileName, ...(take.path ? { path: take.path } : {}), sampleRate: take.sampleRate, duration: take.duration },
      });
    } catch (e) {
      this.session.error.set(`Не вдалося розпізнати запис: ${message(e)}`);
    } finally {
      this.busy.set(null);
      this.progress.set(null);
    }
  }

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
