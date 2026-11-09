/**
 * Metronome click: a short decaying 1.8 kHz sine burst, precomputed once.
 * Runs inside the worklet: `createClick` MUST stay self-contained (stringified by worklet/source.ts).
 */
export interface ClickVoice {
  trigger(): void;
  /** Add samples into out[from, to). */
  render(out: Float32Array, from: number, to: number): void;
}

export function createClick(sampleRate: number): ClickVoice {
  const HZ = 1800;
  const DECAY = 0.008; // s
  const AMP = 0.5;
  const table = new Float32Array(Math.round(sampleRate * 0.04));
  for (let i = 0; i < table.length; i++) {
    const t = i / sampleRate;
    table[i] = AMP * Math.sin(2 * Math.PI * HZ * t) * Math.exp(-t / DECAY);
  }
  let pos = table.length;
  return {
    trigger() {
      pos = 0;
    },
    render(out, from, to) {
      for (let i = from; i < to && pos < table.length; i++) out[i] += table[pos++];
    },
  };
}
