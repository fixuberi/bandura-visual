import { decodeWav } from '../../core/recording';

/** A take to calibrate from or transcribe: just recorded (core/recording) or opened from a file. */
export interface Take {
  readonly samples: Float32Array;
  readonly sampleRate: number;
  /** Seconds. */
  readonly duration: number;
  readonly fileName: string;
  /** Full path when Electron knows it (saved take, file from the dialog). */
  readonly path?: string;
}

/** Most sources are 44.1 / 48 kHz; the analysis works at any rate (templates on a Hz grid). */
const FALLBACK_RATE = 48000;

/**
 * File bytes → mono PCM. Our own WAV (24-bit PCM mono, what «Запис» writes) is read exactly, at its own rate.
 * Anything else the browser can decode (other WAV, FLAC, MP3, OGG, M4A) goes through Web Audio `decodeAudioData`,
 * resampled to 48 kHz and channels averaged.
 */
export async function decodeAudioFile(bytes: ArrayBuffer, fileName: string, path?: string): Promise<Take> {
  try {
    const r = decodeWav(bytes);
    return { ...r, fileName, ...(path ? { path } : {}) };
  } catch {
    // not our WAV layout: let the browser decode it
  }
  const Ctx = globalThis.OfflineAudioContext;
  if (!Ctx) throw new Error('цей формат тут не читається — потрібен WAV PCM 24-bit моно');
  const ctx = new Ctx(1, 1, FALLBACK_RATE);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    throw new Error('не вдалося прочитати аудіофайл');
  }
  const samples = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < ch.length; i++) samples[i] += ch[i] / buffer.numberOfChannels;
  }
  return { samples, sampleRate: buffer.sampleRate, duration: buffer.duration, fileName, ...(path ? { path } : {}) };
}
