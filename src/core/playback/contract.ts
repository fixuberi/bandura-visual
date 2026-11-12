/**
 * Transport contract shared by core/playback (implementation, chunk M1b) and app/ (UI, chunk M1c).
 * Times are composition seconds at 100 % tempo — the same unit as Timeline.tOn/tOff.
 */
import type { Instrument } from '../instrument';
import type { Timeline } from '../timeline';

export type PlaybackStatus = 'stopped' | 'playing' | 'paused';

export interface LoopRange {
  from: number;
  to: number;
}

export interface PlaybackState {
  status: PlaybackStatus;
  /** Position when the state changed; for a live position use Transport.now(). */
  position: number;
  /** 0.25–1.5 */
  tempoFactor: number;
  loop: LoopRange | null;
  metronome: boolean;
  /** Voice part (Timeline.melody) audible on the sopilka (F16). Default true. */
  voice: boolean;
  /** Voice (sopilka) volume 0–1.5, 1 = the reference level; independent of `voice`. Default 1. */
  voiceVolume: number;
  latencyCalibrationMs: number;
}

export interface Transport {
  load(timeline: Timeline, instrument: Instrument, tempoBpm: number): void;
  /** Must be called from a user gesture the first time (AudioContext resume). */
  play(): Promise<void>;
  pause(): void;
  seek(position: number): void;
  setTempo(factor: number): void;
  setLoop(range: LoopRange | null): void;
  setMetronome(on: boolean): void;
  /** Voice part on/off. Off: sounding notes fade out at once; on: sound resumes from the next voice onset. */
  setVoiceEnabled(on: boolean): void;
  /** Voice volume, clamped to 0–1.5 (1 = reference level). Smoothed in the worklet; stays when the voice is switched off/on. */
  setVoiceVolume(v: number): void;
  setLatencyCalibration(ms: number): void;
  /** Composition time that is audible right now (output latency and calibration applied). Cheap; call every frame. */
  now(): number;
  state(): PlaybackState;
  subscribe(listener: (state: PlaybackState) => void): () => void;
  dispose(): void;
}
