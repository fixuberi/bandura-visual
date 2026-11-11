import type { Recording } from '../index';

/**
 * WAV container, the one format this app writes: RIFF/WAVE, PCM (format 1), mono, 24-bit little-endian.
 * Why 24-bit PCM and not 32-bit float: opens everywhere (Audacity, Windows, every DAW) with the plain 44-byte
 * header, and 24 bits hold everything the microphone's converter delivers (float32 has a 24-bit mantissa), at 3/4
 * of the size. Samples are clipped to [-1, 1] and scaled by 8388607, so ±1.0 round-trips exactly.
 */
const FULL_SCALE = 8388607;
const HEADER = 44;

export function encodeWav(rec: Recording): ArrayBuffer {
  const n = rec.samples.length;
  const dataBytes = n * 3;
  if (dataBytes > 0xffffffff - 36) throw new Error('Запис завеликий для WAV');
  const out = new ArrayBuffer(HEADER + dataBytes);
  const v = new DataView(out);
  const tag = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  tag(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rec.sampleRate, true);
  v.setUint32(28, rec.sampleRate * 3, true); // byte rate
  v.setUint16(32, 3, true); // block align
  v.setUint16(34, 24, true);
  tag(36, 'data');
  v.setUint32(40, dataBytes, true);
  let at = HEADER;
  for (let i = 0; i < n; i++, at += 3) {
    const x = rec.samples[i];
    const q = Math.round(Math.max(-1, Math.min(1, x === x ? x : 0)) * FULL_SCALE); // NaN → 0
    v.setUint8(at, q & 0xff);
    v.setUint8(at + 1, (q >> 8) & 0xff);
    v.setUint8(at + 2, (q >> 16) & 0xff);
  }
  return out;
}

/** Reads the files `encodeWav` writes (PCM, 1 channel, 24-bit); extra chunks are skipped. Throws on anything else. */
export function decodeWav(bytes: ArrayBuffer | Uint8Array): Recording {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const tag = (at: number) =>
    String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));
  if (u8.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Це не WAV-файл');
  let sampleRate = 0;
  let pos = 12;
  while (pos + 8 <= u8.length) {
    const id = tag(pos);
    const size = v.getUint32(pos + 4, true);
    const body = pos + 8;
    if (id === 'fmt ') {
      const ok =
        v.getUint16(body, true) === 1 && v.getUint16(body + 2, true) === 1 && v.getUint16(body + 14, true) === 24;
      if (!ok) throw new Error('Підтримується лише WAV PCM, моно, 24 біти');
      sampleRate = v.getUint32(body + 4, true);
    } else if (id === 'data') {
      if (!sampleRate) throw new Error('WAV без блоку fmt');
      const n = Math.floor(Math.min(size, u8.length - body) / 3);
      const samples = new Float32Array(n);
      for (let i = 0, at = body; i < n; i++, at += 3) {
        const q = ((v.getUint8(at) | (v.getUint8(at + 1) << 8) | (v.getUint8(at + 2) << 16)) << 8) >> 8; // sign-extend
        samples[i] = q / FULL_SCALE;
      }
      return { sampleRate, samples, duration: n / sampleRate };
    }
    pos = body + size + (size & 1);
  }
  throw new Error('WAV без даних');
}
