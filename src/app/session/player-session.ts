import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { myBandura, type Instrument } from '../../core/instrument';
import type { LoopRange, PlaybackState } from '../../core/playback/contract';
import type { Score } from '../../core/score';
import { buildTimeline, type Timeline } from '../../core/timeline';
import { TRANSPORT } from '../transport/transport.token';
import { readScoreFile } from './read-score-file';

/** Relative to <base href>, so it works from the dev server and from Electron's file:// alike. */
export const DEMO_URL = 'demo/chords.musicxml';

export interface LoadedPiece {
  name: string;
  score: Score;
  timeline: Timeline;
}

/**
 * What is loaded and how it plays. The only place that talks to the Transport; components read the signals
 * and call these methods. Playback state is mirrored from `transport.subscribe` — the Transport stays the truth
 * (e.g. "loop on" = `playback().loop !== null`). The live position is NOT a signal: views read it per frame
 * through FrameClock.
 */
@Injectable({ providedIn: 'root' })
export class PlayerSession {
  private readonly transport = inject(TRANSPORT);

  readonly instrument: Instrument = myBandura;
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

  openFile(file: File): Promise<void> {
    return this.loadFrom(file.name, file.name, () => file.arrayBuffer());
  }

  openDemo(): Promise<void> {
    return this.loadFrom('Демо: акорди', DEMO_URL, async () => {
      const response = await fetch(DEMO_URL);
      if (!response.ok) throw new Error(`демо недоступне (${response.status})`);
      return response.arrayBuffer();
    });
  }

  load(name: string, score: Score): void {
    const timeline = buildTimeline(score, this.instrument);
    this.transport.pause();
    this.transport.load(timeline, this.instrument, score.tempoBpm);
    this.loopRange.set(null);
    this.transport.setLoop(null);
    this.piece.set({ name, score, timeline });
    this.error.set(null);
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

  private async loadFrom(name: string, fileName: string, bytes: () => Promise<ArrayBuffer>): Promise<void> {
    try {
      this.load(name, readScoreFile(fileName, await bytes()));
    } catch (e) {
      this.error.set(`Не вдалося відкрити «${name}»: ${message(e)}`);
    }
  }
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
