import type { Instrument } from '../../core/instrument';
import type { LoopRange, PlaybackState, PlaybackStatus, Transport } from '../../core/playback/contract';
import type { Timeline } from '../../core/timeline';

/**
 * Transport without sound: a wall clock (performance.now) that follows the contract, so the whole UI
 * works before the real audio Transport (core/playback) is wired in. Metronome and voice are only remembered.
 *
 * Position model: `anchorPos` (composition seconds) at wall time `anchorClock`; while playing,
 * position = anchorPos + elapsed × tempoFactor, wrapped by the loop, stopped at the end.
 */
export class SilentTransport implements Transport {
  private duration = 0;
  private status: PlaybackStatus = 'stopped';
  private anchorPos = 0;
  private anchorClock = 0;
  private tempoFactor = 1;
  private loop: LoopRange | null = null;
  private metronome = false;
  private voice = true;
  private voiceVolume = 1;
  private latencyMs = 0;
  private readonly listeners = new Set<(state: PlaybackState) => void>();

  constructor(private readonly clock: () => number = () => performance.now()) {}

  load(timeline: Timeline, _instrument: Instrument, _tempoBpm: number): void {
    this.duration = timeline.duration;
    this.status = 'stopped';
    this.anchorPos = 0;
    this.loop = null;
    this.emit();
  }

  async play(): Promise<void> {
    if (this.status === 'playing' || this.duration <= 0) return;
    if (this.anchorPos >= this.duration) this.anchorPos = this.loop?.from ?? 0;
    this.anchorClock = this.clock();
    this.status = 'playing';
    this.emit();
  }

  pause(): void {
    if (this.status !== 'playing') return;
    this.reanchor();
    this.status = 'paused';
    this.emit();
  }

  seek(position: number): void {
    this.anchorPos = clamp(position, 0, this.duration);
    this.anchorClock = this.clock();
    this.emit();
  }

  setTempo(factor: number): void {
    this.reanchor();
    this.tempoFactor = clamp(factor, 0.25, 1.5);
    this.emit();
  }

  setLoop(range: LoopRange | null): void {
    this.reanchor();
    this.loop = range && range.to > range.from ? { from: range.from, to: range.to } : null;
    this.emit();
  }

  setMetronome(on: boolean): void {
    this.metronome = on;
    this.emit();
  }

  setVoiceEnabled(on: boolean): void {
    this.voice = on;
    this.emit();
  }

  setVoiceVolume(v: number): void {
    this.voiceVolume = Number.isFinite(v) ? Math.min(1.5, Math.max(0, v)) : 1;
    this.emit();
  }

  setLatencyCalibration(ms: number): void {
    this.latencyMs = ms;
    this.emit();
  }

  now(): number {
    const position = this.position();
    // Same sign as the audio Transport: a later sound (positive calibration) shows the picture later.
    return this.status === 'playing' ? position - (this.latencyMs / 1000) * this.tempoFactor : position;
  }

  state(): PlaybackState {
    const position = this.position(); // first: it may stop playback at the end
    return {
      status: this.status,
      position,
      tempoFactor: this.tempoFactor,
      loop: this.loop,
      metronome: this.metronome,
      voice: this.voice,
      voiceVolume: this.voiceVolume,
      latencyCalibrationMs: this.latencyMs,
    };
  }

  subscribe(listener: (state: PlaybackState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.listeners.clear();
    this.status = 'stopped';
  }

  /** Live position; reaching the end (no loop) stops playback and notifies listeners. */
  private position(): number {
    if (this.status !== 'playing') return this.anchorPos;
    let p = this.anchorPos + ((this.clock() - this.anchorClock) / 1000) * this.tempoFactor;
    const loop = this.loop;
    if (loop && this.anchorPos < loop.to && p >= loop.to) {
      p = loop.from + ((p - loop.from) % (loop.to - loop.from));
    } else if (p >= this.duration) {
      this.anchorPos = this.duration;
      this.status = 'stopped';
      this.emit();
      return this.duration;
    }
    return p;
  }

  private reanchor(): void {
    this.anchorPos = this.position();
    this.anchorClock = this.clock();
  }

  private emit(): void {
    const state = this.state();
    for (const listener of this.listeners) listener(state);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
