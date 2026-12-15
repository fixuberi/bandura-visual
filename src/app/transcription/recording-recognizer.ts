import { Injectable, computed, inject, signal } from '@angular/core';
import type { CalibrationInfo } from '../../core/library';
import type { CalibrationResult, RecordingCalibration, TranscribePhase } from '../../core/recognition/recording';
import { LIBRARY, LibrarySession } from '../library/library-session';
import { PlayerSession } from '../session/player-session';
import { decodeAudioFile, type Take } from './audio-file';
import { runCalibration, runTranscription } from './dsp/dsp-client';

export type { Take } from './audio-file';

/** The calibration recognition uses now (the newest saved one of the instrument). */
export interface ActiveCalibration {
  readonly calibration: RecordingCalibration;
  readonly createdAt: number;
  readonly sourceName: string;
}

/** A calibration take measured but not saved yet: the panel shows its table, «Зберегти» keeps it. */
export interface PendingCalibration {
  readonly fileName: string;
  readonly result: CalibrationResult;
}

export const NO_CALIBRATION_TEXT =
  'Струни ще не відкалібровано. Відкрийте «Калібрування»: запишіть або відкрийте запис струн 1 → 21 (по одному щипку, пауза ≈ 3 с) і збережіть.';

const PHASE_TEXT: Record<TranscribePhase, string> = { spectrum: 'спектр', attacks: 'атаки', notes: 'ноти' };

/**
 * F15 in the app: a recording → notes. How it works:
 *   takes        the last take of «Запис» (app/recording, `lastTake`) or an audio file («Відкрити запис…»: Electron dialog
 *                in main → bytes + path; in a browser a file input) → audio-file.ts → mono PCM
 *   calibrate    take of strings 1 → 21 → dsp/ (Web Worker: core/recognition/recording calibrateStrings) → `pending`
 *                (table: Hz, cents vs preset, problems) → `saveCalibration` → library `calibrations` (history kept,
 *                newest = active). The preset Hz are not changed: the synth plays the preset (proposed).
 *   transcribe   take + active calibration → dsp/ (transcribeRecording) → Score (source 'recording', tempo 60) →
 *                player → library with a reference to the audio file (name, path, rate, length; no audio stored).
 *                No calibration → `NO_CALIBRATION_TEXT` in the player's error line.
 * One job at a time (`busy`, `progressText`); errors go to PlayerSession.error like the rest of the toolbar.
 */
@Injectable({ providedIn: 'root' })
export class RecordingRecognizer {
  private readonly session = inject(PlayerSession);
  private readonly librarySession = inject(LibrarySession);
  private readonly library = inject(LIBRARY);
  private readonly desktop = window.banduraDesktop;

  readonly active = signal<ActiveCalibration | null>(null);
  readonly history = signal<CalibrationInfo[]>([]);
  readonly pending = signal<PendingCalibration | null>(null);
  /** The newest take of «Запис» in this session (kept in memory). */
  readonly lastTake = signal<Take | null>(null);
  /** The calibration panel shows itself when this turns true (also from the recorder row). */
  readonly panelOpen = signal(false);
  readonly busy = signal<'calibrate' | 'transcribe' | null>(null);
  private readonly progress = signal<{ phase: TranscribePhase; fraction: number } | null>(null);
  readonly progressText = computed(() => {
    const b = this.busy();
    if (!b) return '';
    if (b === 'calibrate') return 'Вимірюю струни…';
    const p = this.progress();
    return p ? `Розпізнаю: ${PHASE_TEXT[p.phase]}, ${Math.round(p.fraction * 100)}%` : 'Розпізнаю…';
  });
  private loaded: Promise<void> | null = null;

  /** Reads the active calibration from the library (once; again after saving). */
  load(): Promise<void> {
    this.loaded ??= this.readActive();
    return this.loaded;
  }

  openPanel(): void {
    void this.load();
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

  /** Measures a take of strings 1 → 21; the result waits in `pending` for «Зберегти». */
  async calibrate(take: Take): Promise<void> {
    if (this.busy()) return;
    this.busy.set('calibrate');
    this.pending.set(null);
    try {
      const { result, seconds } = await runCalibration(take.samples, take.sampleRate);
      console.info(
        `[recording] калібрування «${take.fileName}»: ${result.problems.length ? `помилки ${result.problems.length}` : 'ок'}, ` +
          `струн ${result.strings.filter((s) => s.ok).length}/${result.strings.length}, ${seconds} с на ${take.duration.toFixed(1)} с`,
      );
      this.pending.set({ fileName: take.fileName, result });
    } catch (e) {
      this.session.error.set(`Калібрування не вдалося: ${message(e)}`);
    } finally {
      this.busy.set(null);
    }
  }

  /** Keeps the pending calibration (if accepted) and makes it active. */
  async saveCalibration(): Promise<boolean> {
    const p = this.pending();
    const calibration = p?.result.calibration;
    if (!p || !calibration) return false;
    try {
      if (this.library) await this.library.saveCalibration(calibration, p.fileName);
      this.active.set({ calibration, createdAt: Date.now(), sourceName: p.fileName });
      this.pending.set(null);
      if (this.library) this.history.set(await this.library.calibrations(calibration.instrumentId));
      return true;
    } catch (e) {
      this.session.error.set(`Бібліотека: не вдалося зберегти калібрування: ${message(e)}`);
      return false;
    }
  }

  discardPending(): void {
    this.pending.set(null);
  }

  /** «Відкрити запис…»: pick a file, then transcribe it. `onPicked` runs once a file was chosen (not when cancelled). */
  async openAndTranscribe(onPicked?: () => void): Promise<void> {
    if (this.busy()) return;
    await this.load();
    if (!this.active()) {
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
    await this.load();
    const active = this.active();
    if (!active) {
      this.session.error.set(NO_CALIBRATION_TEXT);
      return;
    }
    this.busy.set('transcribe');
    this.progress.set(null);
    try {
      const title = take.fileName.replace(/\.[^.]+$/, '') || take.fileName;
      const { result, seconds } = await runTranscription(take.samples, take.sampleRate, active.calibration, title, (phase, fraction) =>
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

  private async readActive(): Promise<void> {
    if (!this.library) return;
    try {
      const id = this.session.instrument.id;
      const latest = await this.library.latestCalibration(id);
      if (latest) this.active.set({ calibration: latest.calibration, createdAt: latest.createdAt, sourceName: latest.sourceName });
      this.history.set(await this.library.calibrations(id));
    } catch (e) {
      this.session.error.set(`Бібліотека: не вдалося прочитати калібрування: ${message(e)}`);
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
