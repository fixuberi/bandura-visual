import { CAPTURE_CHUNK_FRAMES, CAPTURE_PROCESSOR_NAME, type FromCapture, type ToCapture } from './capture/processor';
import { assemble, meterFraction, peakOf } from './capture/signal';
import { captureWorkletSource } from './capture/source';
import { decodeWav, encodeWav, type Recording } from './index';

const rec = (samples: number[], sampleRate = 48000): Recording => ({
  sampleRate,
  samples: Float32Array.from(samples),
  duration: samples.length / sampleRate,
});

describe('WAV', () => {
  it('writes a canonical 44-byte header: PCM, mono, 24-bit', () => {
    const bytes = encodeWav(rec([0, 0.5, -0.5], 44100));
    const v = new DataView(bytes);
    const tag = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
    expect(bytes.byteLength).toBe(44 + 9);
    expect([tag(0), tag(8), tag(12), tag(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data']);
    expect(v.getUint32(4, true)).toBe(bytes.byteLength - 8);
    expect(v.getUint16(20, true)).toBe(1);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint32(24, true)).toBe(44100);
    expect(v.getUint32(28, true)).toBe(44100 * 3);
    expect(v.getUint16(32, true)).toBe(3);
    expect(v.getUint16(34, true)).toBe(24);
    expect(v.getUint32(40, true)).toBe(9);
  });

  it('round-trips within 24-bit precision, keeping rate and length', () => {
    const src = rec(Array.from({ length: 5000 }, (_, i) => Math.sin(i * 0.05) * 0.8), 96000);
    const back = decodeWav(encodeWav(src));
    expect(back.sampleRate).toBe(96000);
    expect(back.samples.length).toBe(5000);
    expect(back.duration).toBeCloseTo(5000 / 96000, 9);
    let worst = 0;
    src.samples.forEach((x, i) => (worst = Math.max(worst, Math.abs(x - back.samples[i]))));
    expect(worst).toBeLessThan(1e-6);
  });

  it('clips to [-1, 1]; ±1 are exact, NaN becomes silence', () => {
    const back = decodeWav(encodeWav(rec([1, -1, 3.5, -7, NaN, 0])));
    expect([...back.samples]).toEqual([1, -1, 1, -1, 0, 0]);
  });

  it('skips extra chunks and rejects other formats', () => {
    const wav = new Uint8Array(encodeWav(rec([0.25, -0.25])));
    const extra = new Uint8Array([...'LIST'].map((c) => c.charCodeAt(0)).concat([3, 0, 0, 0, 1, 2, 3, 0]));
    const withList = new Uint8Array([...wav.slice(0, 36), ...extra, ...wav.slice(36)]);
    expect(decodeWav(withList).samples.length).toBe(2);
    const bad = wav.slice();
    new DataView(bad.buffer).setUint16(34, 16, true);
    expect(() => decodeWav(bad)).toThrow();
    expect(() => decodeWav(new Uint8Array(20))).toThrow();
  });
});

describe('signal helpers', () => {
  it('peakOf finds the largest magnitude', () => {
    expect(peakOf(Float32Array.from([0.1, -0.7, 0.3]))).toBeCloseTo(0.7);
    expect(peakOf(new Float32Array(0))).toBe(0);
  });
  it('assemble joins chunks in order', () => {
    const out = assemble([Float32Array.from([1, 2]), Float32Array.from([3]), Float32Array.from([4, 5])], 5);
    expect([...out]).toEqual([1, 2, 3, 4, 5]);
  });
  it('meterFraction is dB-scaled and bounded', () => {
    expect(meterFraction(0)).toBe(0);
    expect(meterFraction(1)).toBe(1);
    expect(meterFraction(2)).toBe(1);
    expect(meterFraction(0.001)).toBeCloseTo(0, 6); // −60 dB
    expect(meterFraction(0.1)).toBeCloseTo(2 / 3, 6); // −20 dB
  });
});

/** Evaluates the exact worklet module source in a fake AudioWorkletGlobalScope. */
function bootCapture() {
  const posted: FromCapture[] = [];
  let ctor: (new () => { port: { onmessage: ((e: { data: ToCapture }) => void) | null }; process(i: Float32Array[][]): boolean }) | null = null;
  let name = '';
  class AudioWorkletProcessor {
    port = { postMessage: (m: FromCapture) => posted.push(m), onmessage: null };
  }
  vi.stubGlobal('AudioWorkletProcessor', AudioWorkletProcessor);
  vi.stubGlobal('registerProcessor', (n: string, c: typeof ctor) => ((name = n), (ctor = c)));
  try {
    new Function(captureWorkletSource())();
  } finally {
    vi.unstubAllGlobals();
  }
  expect(name).toBe(CAPTURE_PROCESSOR_NAME);
  const proc = new ctor!();
  return { proc, posted };
}

describe('capture worklet', () => {
  it('has no compiler helpers in its source', () => {
    expect(captureWorkletSource()).not.toMatch(/__(?:spread|extends|assign|publicField|name)\b/);
  });

  it('posts full chunks, then the remainder on flush, losing no sample', () => {
    const { proc, posted } = bootCapture();
    const blocks = 20; // 2560 frames = 2 chunks + 512
    let k = 0;
    for (let b = 0; b < blocks; b++) {
      const block = Float32Array.from({ length: 128 }, () => ++k);
      expect(proc.process([[block]])).toBe(true);
    }
    expect(posted.filter((m) => m.type === 'chunk').length).toBe(2);
    proc.port.onmessage!({ data: { type: 'flush' } });
    const chunks = posted.flatMap((m) => (m.type === 'chunk' ? [m.samples] : []));
    expect(posted.at(-1)?.type).toBe('flushed');
    expect(chunks.map((c) => c.length)).toEqual([CAPTURE_CHUNK_FRAMES, CAPTURE_CHUNK_FRAMES, 512]);
    const all = assemble(chunks, 2560);
    expect(all[0]).toBe(1);
    expect(all[2559]).toBe(2560);
    expect(all.every((x, i) => x === i + 1)).toBe(true);
  });

  it('records silence when no input is connected', () => {
    const { proc, posted } = bootCapture();
    proc.process([[]]);
    proc.port.onmessage!({ data: { type: 'flush' } });
    const c = posted[0] as { samples: Float32Array };
    expect(c.samples.length).toBe(128);
    expect(peakOf(c.samples)).toBe(0);
  });
});
