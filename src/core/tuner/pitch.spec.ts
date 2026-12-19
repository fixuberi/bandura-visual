import { repoFile, SPIKE_S3_DIR } from '../fixtures/load';
import { MY_BANDURA, tunerTargets } from '../instrument';
import { estimatePitch, pitchNear, refinePitch, searchRange, windowSize } from './index';

/**
 * The estimator on synthetic strings (BV-16 chunk 2, critic #11): each of the 21 targets of «Моя бандура» ±40 c, its
 * partials' levels from strings-1-21.wav (`partials_db`, weak fundamentals: string 1 at −32 dB under partial 4), upper
 * partials sharp by +0…15 c (stiffness), at 44.1 and 48 kHz. The fundamental is the truth.
 */
interface Measured {
  string: number;
  partials_db: number[];
}
const partials = (JSON.parse(new TextDecoder().decode(repoFile(`${SPIKE_S3_DIR}/out/calibration.json`))) as { strings: Measured[] }).strings;
const targets = tunerTargets(MY_BANDURA);
const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);

function random(seed: number): () => number {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
}

/** Stiffness profiles: cents of partial k (k = 1 → 0). */
const STIFF: Record<string, (k: number) => number> = {
  harmonic: () => 0,
  quadratic: (k) => (15 * (k * k - 1)) / 63,
  'flat +15': (k) => (k === 1 ? 0 : 15),
};

/** A decaying string: partials at `db` (0 = strongest), partial k at k·f0 + stiff(k) cents, peak ≈ 0.3, noise −70 dBFS. */
function tone(sampleRate: number, f0: number, db: readonly number[], stiff: (k: number) => number, seconds = 0.5, seed = 1): Float32Array {
  const n = Math.round(seconds * sampleRate);
  const x = new Float32Array(n);
  const rand = random(seed);
  const parts = db
    .map((d, i) => ({ k: i + 1, amp: 10 ** (d / 20), phase: Math.PI * (rand() + 1) }))
    .filter(({ k }) => k * f0 < sampleRate / 2 - 500);
  const total = parts.reduce((s, p) => s + p.amp, 0);
  for (const { k, amp, phase } of parts) {
    const w = (2 * Math.PI * k * f0 * 2 ** (stiff(k) / 1200)) / sampleRate;
    const a = (0.3 * amp) / total;
    for (let i = 0; i < n; i++) x[i] += a * Math.exp(-i / sampleRate / 1.5) * Math.sin(w * i + phase);
  }
  for (let i = 0; i < n; i++) x[i] += 3e-4 * rand();
  return x;
}

describe('tuner pitch: window and search range', () => {
  it('W = 2048 at 48 kHz, scaled by the rate, grown only for a low search', () => {
    expect(windowSize(48000)).toBe(2048);
    expect(windowSize(44100)).toBe(1882);
    const { minHz, maxHz } = searchRange(targets);
    expect(cents(targets[0].targetHz, minHz)).toBeCloseTo(600, 6);
    expect(cents(maxHz, targets[20].targetHz)).toBeCloseTo(600, 6);
    expect(windowSize(48000, minHz)).toBe(2048);
    expect(windowSize(44100, minHz)).toBe(1882);
    expect(windowSize(48000, 30)).toBe(2800);
    console.info(`[BV-16 pitch] full range ${minHz.toFixed(1)}–${maxHz.toFixed(1)} Hz; W needed for it at 48 kHz: ${Math.ceil((1.75 * 48000) / minHz)}`);
  });
});

describe('tuner pitch: synthetic strings', () => {
  for (const sampleRate of [44100, 48000]) {
    it(`prior ±600 c → within ±1 c of the fundamental on 21 strings ±40 c, every stiffness (${sampleRate} Hz)`, () => {
      const w = windowSize(sampleRate);
      const range = searchRange(targets);
      let worst = 0;
      let worstNsdf = 0;
      const octaves: string[] = [];
      let full = 0;
      const misses: string[] = [];
      for (const t of targets) {
        const db = partials[t.order - 1].partials_db;
        for (const off of [-40, 40]) {
          const f0 = t.targetHz * 2 ** (off / 1200);
          for (const [name, stiff] of Object.entries(STIFF)) {
            const x = tone(sampleRate, f0, db, stiff, 0.5, t.order * 7 + off);
            const near = pitchNear(x, sampleRate, w, t.targetHz);
            expect(near, `s${t.order} ${off} c ${name}`).not.toBeNull();
            const err = cents(near!.hz, f0);
            if (Math.abs(err) > 1) misses.push(`s${t.order} ${off} c ${name}: ${err.toFixed(2)}`);
            worst = Math.max(worst, Math.abs(err));
            worstNsdf = Math.max(worstNsdf, Math.abs(cents(near!.nsdfHz, f0)));
            const e = estimatePitch(x.subarray(x.length - w), sampleRate, range);
            full++;
            if (!e || Math.abs(cents(e.hz, f0)) > 600) octaves.push(`s${t.order} ${off} ${name}: ${e ? Math.round(cents(e.hz, f0)) : '—'}`);
          }
        }
      }
      console.info(
        `[BV-16 pitch] ${sampleRate} Hz: refined max |err| ${worst.toFixed(2)} c, NSDF alone ${worstNsdf.toFixed(1)} c; ` +
          `full range: ${octaves.length}/${full} off by > 600 c (not gated: the tracker locks) ${octaves.join(', ')}`,
      );
      expect(misses).toEqual([]);
    });
  }

  it('silence and white noise → null, in both searches', () => {
    const sampleRate = 48000;
    const w = windowSize(sampleRate);
    const range = searchRange(targets);
    const silence = new Float32Array(w);
    expect(estimatePitch(silence, sampleRate, range)).toBeNull();
    expect(estimatePitch(silence, sampleRate, { priorHz: 365, cents: 600 })).toBeNull();
    for (const level of [0.01, 0.1, 0.5]) {
      for (let seed = 1; seed <= 20; seed++) {
        const rand = random(seed);
        const noise = Float32Array.from({ length: sampleRate / 2 }, () => level * rand());
        expect(estimatePitch(noise.subarray(noise.length - w), sampleRate, range)).toBeNull();
        for (const t of [targets[0], targets[10], targets[20]]) expect(pitchNear(noise, sampleRate, w, t.targetHz)).toBeNull();
      }
    }
  });

  it('50 Hz hum at −40 dB under string 1 does not pull it (±1 c)', () => {
    const sampleRate = 48000;
    const s1 = targets[0];
    const x = tone(sampleRate, s1.targetHz, partials[0].partials_db, STIFF['quadratic']);
    let energy = 0;
    for (const v of x) energy += v * v;
    const hum = Math.sqrt((2 * energy) / x.length) * 10 ** (-40 / 20);
    for (let i = 0; i < x.length; i++) x[i] += hum * Math.sin((2 * Math.PI * 50 * i) / sampleRate);
    const near = pitchNear(x, sampleRate, windowSize(sampleRate), s1.targetHz);
    expect(Math.abs(cents(near!.hz, s1.targetHz))).toBeLessThan(1);
    // The refine alone, pointed right at the hum's side of the window, still finds the string.
    expect(Math.abs(cents(refinePitch(x, sampleRate, s1.targetHz * 2 ** (-30 / 1200))!, s1.targetHz))).toBeLessThan(1);
  });

  it('cost per call at 48 kHz (logged)', () => {
    const sampleRate = 48000;
    const w = windowSize(sampleRate);
    const range = searchRange(targets);
    const x = tone(sampleRate, targets[10].targetHz, partials[10].partials_db, STIFF['quadratic']);
    const frame = x.subarray(x.length - w);
    const time = (runs: number, f: () => unknown) => {
      f();
      const t0 = performance.now();
      for (let i = 0; i < runs; i++) f();
      return (performance.now() - t0) / runs;
    };
    const full = time(200, () => estimatePitch(frame, sampleRate, range));
    const prior = time(200, () => estimatePitch(frame, sampleRate, { priorHz: targets[10].targetHz, cents: 600 }));
    const refine = time(30, () => refinePitch(x, sampleRate, targets[10].targetHz));
    const near = time(30, () => pitchNear(x, sampleRate, w, targets[10].targetHz));
    console.info(
      `[BV-16 pitch] cost W = ${w}: estimate full ${full.toFixed(3)} ms, prior ${prior.toFixed(3)} ms; ` +
        `refine 0.5 s ${refine.toFixed(2)} ms; pitchNear ${near.toFixed(2)} ms (a 1024-frame chunk = 21.3 ms)`,
    );
    expect(full).toBeLessThan(21);
  });
});
