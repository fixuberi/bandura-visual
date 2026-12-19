import { MY_BANDURA, tunerTargets, type TunerTarget } from '../instrument';
import { createTuner, hopSize, type TunerReading } from './index';

/**
 * The tracker on synthetic plucks (BV-16 chunk 3): lifecycle, modes, hold, level and chunk-size independence. The real
 * take is in track-recording.spec.ts.
 */
const RATE = 48000;
const targets = tunerTargets(MY_BANDURA);
const t = (order: number): TunerTarget => targets[order - 1];
const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);

function random(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

/** A plucked string: 6 partials at 1/k, decaying with τ = `decay` s, then `tail` s of −70 dBFS noise. */
function pluck(f0: number, seconds: number, opts: { amp?: number; decay?: number; seed?: number } = {}): Float32Array {
  const { amp = 0.3, decay = 0.8, seed = 1 } = opts;
  const n = Math.round(seconds * RATE);
  const x = new Float32Array(n);
  const rand = random(seed);
  for (let k = 1; k <= 6; k++) {
    const w = (2 * Math.PI * k * f0) / RATE;
    const a = (amp / k) * 0.4;
    const ph = Math.PI * (rand() + 1);
    for (let i = 0; i < n; i++) x[i] += a * Math.exp(-i / RATE / decay) * Math.sin(w * i + ph);
  }
  for (let i = 0; i < n; i++) x[i] += 3e-4 * rand();
  return x;
}

const silence = (seconds: number, seed = 9) => {
  const rand = random(seed);
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => 3e-4 * rand());
};

function concat(...parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

/** Feeds `x` in `chunk`-sample pieces; the reading after every piece, with the stream position. */
function run(tuner: ReturnType<typeof createTuner>, x: Float32Array, chunk = 1024): { end: number; r: TunerReading | null }[] {
  const out: { end: number; r: TunerReading | null }[] = [];
  for (let i = 0; i < x.length; i += chunk) {
    const end = Math.min(x.length, i + chunk);
    tuner.push(x.subarray(i, end));
    out.push({ end, r: tuner.reading() });
  }
  return out;
}

describe('tuner tracker: synthetic plucks', () => {
  it('null before the first reading; silence stays null; level() is dBFS with a floor', () => {
    const tuner = createTuner(RATE, targets, { kind: 'auto' });
    expect(tuner.reading()).toBeNull();
    expect(tuner.level()).toBe(-100);
    run(tuner, silence(1));
    expect(tuner.reading()).toBeNull();
    expect(tuner.level()).toBeLessThan(-60);
    const sine = Float32Array.from({ length: RATE / 2 }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / RATE));
    tuner.push(sine);
    expect(tuner.level()).toBeCloseTo(-3.01, 1);
  });

  it('«Авто»: locks the plucked string, cents from its target, the first reading within 100 ms', () => {
    for (const order of [1, 9, 11, 21]) {
      const f0 = t(order).targetHz * 2 ** (-12 / 1200);
      const tuner = createTuner(RATE, targets, { kind: 'auto' });
      const log = run(tuner, concat(silence(0.3), pluck(f0, 1)));
      const first = log.find((l) => l.r)!;
      expect(first.r!.order, `s${order}`).toBe(order);
      expect((first.end - 0.3 * RATE) / RATE, `s${order}`).toBeLessThanOrEqual(0.1);
      const r = tuner.reading()!;
      expect(r.order).toBe(order);
      expect(r.targetHz).toBe(t(order).targetHz);
      expect(r.cents).toBeCloseTo(-12, 0);
      expect(cents(r.hz, r.targetHz)).toBeCloseTo(r.cents, 6);
      expect(r.held).toBe(false);
    }
  });

  it('hold: the gate closes → the last reading stays, held; the next pluck clears it; reset() → null', () => {
    const tuner = createTuner(RATE, targets, { kind: 'auto' });
    const log = run(tuner, concat(silence(0.2), pluck(t(9).targetHz, 1, { decay: 0.15 }), silence(1)));
    const lastShown = [...log].reverse().find((l) => l.r && !l.r.held)!.r!;
    const held = tuner.reading()!;
    expect(held.held).toBe(true);
    expect(held).toEqual({ ...lastShown, held: true });
    const next = run(tuner, pluck(t(12).targetHz * 2 ** (5 / 1200), 0.6));
    const cleared = next.find((l) => l.r && !l.r.held)!;
    expect(cleared.end / RATE).toBeLessThanOrEqual(0.1);
    expect(cleared.r!.order).toBe(12);
    tuner.reset();
    expect(tuner.reading()).toBeNull();
  });

  it('«Вручну»: reads around the chosen string only (±600 c), never names another', () => {
    const tuner = createTuner(RATE, targets, { kind: 'manual', order: 9 });
    const log = run(tuner, concat(silence(0.2), pluck(t(11).targetHz, 1)));
    for (const { r } of log) {
      if (!r) continue;
      expect(r.order).toBe(9);
      expect(r.targetHz).toBe(t(9).targetHz);
      expect(Math.abs(r.cents)).toBeLessThanOrEqual(600);
    }
    // s11 sits ≈ +390 c above s9's target, inside the ±600 c window.
    expect(tuner.reading()!.cents).toBeGreaterThan(300);
  });

  it('setMode / setTargets (T18): reading and smoothing restart, mode and manual string kept', () => {
    const tuner = createTuner(RATE, targets, { kind: 'auto' });
    const tone = pluck(t(11).targetHz, 1.5, { decay: 2 });
    tuner.push(tone.subarray(0, RATE / 2));
    expect(tuner.reading()!.order).toBe(11);
    tuner.setMode({ kind: 'manual', order: 11 });
    expect(tuner.reading()).toBeNull();
    tuner.push(tone.subarray(RATE / 2, RATE / 2 + 2048));
    expect(tuner.reading()!.order).toBe(11);

    // Another bandura a semitone higher: still «Вручну» on string 11, now ≈ −100 c from its new target.
    const higher = targets.map((x) => ({ ...x, targetHz: x.targetHz * 2 ** (100 / 1200) }));
    tuner.setTargets(higher);
    expect(tuner.reading()).toBeNull();
    tuner.push(tone.subarray(RATE / 2 + 2048, RATE));
    const r = tuner.reading()!;
    expect(r.order).toBe(11);
    expect(r.targetHz).toBe(higher[10].targetHz);
    expect(r.cents).toBeCloseTo(-100, 0);
  });

  it('chunk size never changes a reading (128 / 1024 / 1000 / 4096 samples)', () => {
    const x = concat(silence(0.2), pluck(t(5).targetHz, 1), pluck(t(14).targetHz * 2 ** (20 / 1200), 1, { seed: 3 }), silence(0.5));
    const hop = hopSize(RATE);
    const byHop = (chunk: number) => {
      const m = new Map<number, TunerReading | null>();
      for (const { end, r } of run(createTuner(RATE, targets, { kind: 'auto' }), x, chunk)) m.set(Math.floor(end / hop), r);
      return m;
    };
    const ref = byHop(128);
    let compared = 0;
    for (const chunk of [1024, 1000, 4096]) {
      for (const [h, r] of byHop(chunk)) {
        expect(r, `chunk ${chunk}, hop ${h}`).toEqual(ref.get(h));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(100);
  });
});
