import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { MY_BANDURA, createInstrument, type Instrument } from '../../core/instrument';
import type { LoopRange, PlaybackState } from '../../core/playback/contract';
import type { Score } from '../../core/score';
import { buildTimeline, type Timeline } from '../../core/timeline';
import { sameInstrument } from '../instrument/same-instrument';
import { TRANSPORT } from '../transport/transport.token';
import { readScoreFile } from './read-score-file';

/** Relative to <base href>, so it works from the dev server and from Electron's file:// alike. */
export const DEMO_URL = 'demo/chords.musicxml';
/** The demo's name in the player; it is never saved, so `compositionId` stays null. */
export const DEMO_NAME = 'Демо: акорди';

export interface LoadedPiece {
  name: string;
  score: Score;
  timeline: Timeline;
  /** Library entry this piece is (null = demo / not saved). Set by LibrarySession. */
  compositionId: string | null;
}

/**
 * What is loaded and how it plays. The only place that talks to the Transport; components read the signals
 * and call these methods. Playback state is mirrored from `transport.subscribe` — the Transport stays the truth
 * (e.g. "loop on" = `playback().loop !== null`). The live position is NOT a signal: views read it per frame
 * through FrameClock.
 * The instrument is the active bandura (app/instrument InstrumentSession → `setInstrument`); until it is read, and
 * without a library, «Моя бандура». A new instrument rebuilds the loaded piece like an edit does (`replaceScore`).
 */
@Injectable({ providedIn: 'root' })
export class PlayerSession {
  private readonly transport = inject(TRANSPORT);

  private readonly current = signal<Instrument>(createInstrument(MY_BANDURA), { equal: sameInstrument });
  /** What plays and how notes map to strings. Set by InstrumentSession. */
  readonly instrument = this.current.asReadonly();
  readonly piece = signal<LoadedPiece | null>(null);
  readonly playback = signal<PlaybackState>(this.transport.state());
  /** The selected range, kept while the loop is switched off. */
  readonly loopRange = signal<LoopRange | null>(null);
  readonly loopOn = computed(() => this.playback().loop !== null);
  readonly playing = computed(() => this.playback().status === 'playing');
  readonly error = signal<string | null>(null);

  constructor() {
    const unsubscribe = this.transport.subscribe((state) => this.playback.set(state));
    inject(DestroyRef).onDestroy(unsubscribe);
  }

  /** Resolves with the loaded Score, or null if the file could not be read (the error is in `error`). */
  openFile(file: File): Promise<Score | null> {
    return this.loadFrom(file.name, file.name, () => file.arrayBuffer());
  }

  async openDemo(): Promise<void> {
    await this.loadFrom(DEMO_NAME, DEMO_URL, async () => {
      const response = await fetch(DEMO_URL);
      if (!response.ok) throw new Error(`демо недоступне (${response.status})`);
      return response.arrayBuffer();
    });
  }

  load(name: string, score: Score, compositionId: string | null = null): void {
    const instrument = this.instrument();
    const timeline = buildTimeline(score, instrument);
    this.transport.pause();
    this.transport.load(timeline, instrument, score.tempoBpm);
    if (score.source === 'recording') this.transport.setMetronome(false); // free time (Q13b): no beat to click
    this.loopRange.set(null);
    this.transport.setLoop(null);
    this.piece.set({ name, score, timeline, compositionId });
    this.error.set(null);
  }

  /**
   * An edited version of the loaded piece (M3a): new Timeline into the Transport, same name and library entry.
   * Position, loop (and the kept selection), tempo and play/pause survive — the Transport resets them on load, so
   * they are put back; a playing piece resumes from where it was heard.
   */
  replaceScore(score: Score): void {
    const piece = this.piece();
    if (!piece) return;
    const instrument = this.instrument();
    const timeline = buildTimeline(score, instrument);
    const state = this.transport.state();
    const playing = state.status === 'playing';
    const position = playing ? this.transport.now() : state.position;
    this.transport.load(timeline, instrument, score.tempoBpm);
    this.transport.seek(Math.max(0, Math.min(position, timeline.duration)));
    if (state.loop) this.transport.setLoop(state.loop);
    this.piece.set({ ...piece, score, timeline });
    if (playing) this.transport.play().catch((e) => this.error.set(`Не вдалося продовжити відтворення: ${message(e)}`));
  }

  /**
   * Another bandura (or its new calibration) plays (N3, critic #4b): the loaded piece is rebuilt through `replaceScore`
   * with the same Score object, so position, loop (range and on/off), tempo, play state and the edit history stay.
   * No-op when the instrument is the same (`sameInstrument`).
   */
  setInstrument(instrument: Instrument): void {
    const before = this.instrument();
    this.current.set(instrument);
    if (this.instrument() === before) return;
    const piece = this.piece();
    if (piece) this.replaceScore(piece.score);
  }

  /** Marks the loaded piece as a library entry (after it was saved). No-op if another piece was loaded meanwhile. */
  attachComposition(score: Score, compositionId: string, name: string): void {
    this.piece.update((p) => (p && p.score === score ? { ...p, compositionId, name } : p));
  }

  togglePlay(): void {
    if (this.playing()) this.transport.pause();
    else this.transport.play().catch((e) => this.error.set(`Не вдалося почати відтворення: ${message(e)}`));
  }

  pause(): void {
    this.transport.pause();
  }

  seek(position: number): void {
    this.transport.seek(position);
  }

  setTempo(factor: number): void {
    this.transport.setTempo(factor);
  }

  setMetronome(on: boolean): void {
    this.transport.setMetronome(on);
  }

  setVoice(on: boolean): void {
    this.transport.setVoiceEnabled(on);
  }

  setVoiceVolume(v: number): void {
    this.transport.setVoiceVolume(v);
  }

  setLatencyCalibration(ms: number): void {
    this.transport.setLatencyCalibration(ms);
  }

  /** A new selection turns the loop on. */
  selectLoop(range: LoopRange): void {
    const from = Math.min(range.from, range.to);
    const to = Math.max(range.from, range.to);
    this.loopRange.set({ from, to });
    this.transport.setLoop({ from, to });
  }

  setLoopOn(on: boolean): void {
    this.transport.setLoop(on ? this.loopRange() : null);
  }

  clearLoop(): void {
    this.loopRange.set(null);
    this.transport.setLoop(null);
  }

  private async loadFrom(name: string, fileName: string, bytes: () => Promise<ArrayBuffer>): Promise<Score | null> {
    try {
      const score = readScoreFile(fileName, await bytes());
      this.load(name, score);
      return score;
    } catch (e) {
      this.error.set(`Не вдалося відкрити «${name}»: ${message(e)}`);
      return null;
    }
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
