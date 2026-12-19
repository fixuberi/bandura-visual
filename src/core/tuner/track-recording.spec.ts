import { existsSync } from 'node:fs';
import { RECORDINGS_DIR, repoFile, SPIKE_S3_DIR } from '../fixtures/load';
import { MY_BANDURA, tunerTargets, type TunerTarget } from '../instrument';
import { decodeWav, type Recording } from '../recording';
import { createTuner, hopSize, pitchNear, windowSize, type TunerMode, type TunerReading } from './index';

/**
 * The tracker on the real takes (BV-16 chunk 3, plan T8–T10, T17, T19, T23), fed in 1024-sample chunks as the capture
 * worklet posts them. Truth: spikes/recording-transcribe/out/calibration.json (onset + Hz per string of
 * strings-1-21.wav) and truth/chords.truth.json. Every block skips without its WAV.
 */
const DIR = RECORDINGS_DIR;
const STRINGS = `${DIR}/strings-1-21.wav`;
const CHORDS = `${DIR}/chords.wav`;
const FREE = `${DIR}/free-play.wav`;
const SLOW = 300_000;
const CHUNK = 1024;

interface Truth {
  string: number;
  onset: number;
  hz: number;
}
interface Step {
  /** Stream position after the chunk, seconds. */
  time: number;
  r: TunerReading | null;
}

const targets = tunerTargets(MY_BANDURA);
const target = (order: number): TunerTarget => targets[order - 1];
const cents = (hz: number, ref: number) => 1200 * Math.log2(hz / ref);
const signed = (v: number, d = 1) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1];
const nearest = (hz: number) => targets.reduce((b, t) => (Math.abs(cents(hz, t.targetHz)) < Math.abs(cents(hz, b.targetHz)) ? t : b)).order;
const readJson = <T>(path: string): T => JSON.parse(new TextDecoder().decode(repoFile(path))) as T;

function feed(samples: Float32Array, sampleRate: number, mode: TunerMode = { kind: 'auto' }, chunk = CHUNK): Step[] {
  const tuner = createTuner(sampleRate, targets, mode);
  const out: Step[] = [];
  for (let i = 0; i < samples.length; i += chunk) {
    const end = Math.min(samples.length, i + chunk);
    tuner.push(samples.subarray(i, end));
    out.push({ time: end / sampleRate, r: tuner.reading() });
  }
  return out;
}

/** Linear-interpolation resampling: y[i] = x(i · ratio). ratio > 1 raises the pitch (and shortens). */
function resample(x: Float32Array, ratio: number): Float32Array {
  const n = Math.floor((x.length - 1) / ratio);
  const y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const k = Math.floor(p);
    y[i] = x[k] + (x[k + 1] - x[k]) * (p - k);
  }
  return y;
}

const cut = (take: Recording, from: number, to: number) =>
  take.samples.slice(Math.round(from * take.sampleRate), Math.round(to * take.sampleRate));

/** First step at or after `from` showing `order`, not held. */
const firstOn = (steps: Step[], from: number, order: number) => steps.find((s) => s.time >= from && s.r?.order === order && !s.r.held);

/** The largest back-and-forth: a value above (below) both the lowest (highest) of the `half` values before and after it. */
function reversal(c: number[], half: number): number {
  let m = 0;
  for (let i = half; i + half < c.length; i++) {
    const l = c.slice(i - half, i);
    const r = c.slice(i + 1, i + 1 + half);
    m = Math.max(m, Math.min(c[i] - Math.min(...l), c[i] - Math.min(...r)), Math.min(Math.max(...l) - c[i], Math.max(...r) - c[i]));
  }
  return m;
}

describe.skipIf(!existsSync(STRINGS))('tuner tracker: strings-1-21.wav', () => {
  let take: Recording;
  let truth: Truth[];
  let steps: Step[];
  let costMs: number;

  beforeAll(() => {
    take = decodeWav(repoFile(STRINGS));
    truth = readJson<{ strings: Truth[] }>(`${SPIKE_S3_DIR}/out/calibration.json`).strings;
    const t0 = performance.now();
    steps = feed(take.samples, take.sampleRate);
    costMs = performance.now() - t0;
  }, SLOW);

  /** The steps of string s: from its onset to the next string's onset. */
  const span = (s: Truth) => {
    const next = truth.find((x) => x.string === s.string + 1)?.onset ?? Infinity;
    return steps.filter((x) => x.time >= s.onset && x.time < next);
  };

  it('T8: onset → first reading on the right string ≤ 100 ms on all 21 plucks (median and its cents logged)', () => {
    const delays: number[] = [];
    const rows: string[] = [];
    for (const s of truth) {
      const first = firstOn(steps, s.onset, s.string);
      const ms = first ? (first.time - s.onset) * 1000 : Infinity;
      delays.push(ms);
      rows.push(`s${s.string} ${ms.toFixed(0)} ms ${first ? signed(cents(first.r!.hz, s.hz), 0) : '—'}`);
    }
    console.info(
      `[BV-16 track] T8 48 kHz: max ${Math.max(...delays).toFixed(0)} ms, median ${median(delays).toFixed(0)} ms; ` +
        `cents of the first reading vs the calibration Hz (not gated):\n  ${rows.join('  ')}`,
    );
    expect(Math.max(...delays)).toBeLessThanOrEqual(100);
  });

  it('T9: from the first reading to the hold — one string, no gap, smoothed |Δ| and reversals within the measured gates', () => {
    // Gates measured on this take (chunk 3 log): |Δ| ≤ 1 c holds on ≈ 94 % of hops, not on real moves — the attack
    // glide (first 0.3 s, ≤ 4.5 c), string 1 (−22 → −65 c over 1.3 s, ≈ 2 c per hop) and string 19's catch-up after
    // its NSDF drops under the clarity gate for ≈ 100 ms (3.3 c); the count of hops over 1 c is logged.
    const ATTACK_SECONDS = 0.3;
    const MAX_ATTACK_STEP = 5;
    const MAX_STEP = 4;
    const REVERSAL_HALF = 5; // hops each side: ≈ 107 ms, Y ≈ 213 ms
    const MAX_REVERSAL = 2;
    const fails: string[] = [];
    const rows: string[] = [];
    let attackWorst = 0;
    let settledWorst = 0;
    let over1 = 0;
    let hopsCounted = 0;
    const reversals = [0, 0, 0];
    let held = 0;
    for (const s of truth) {
      const sp = span(s);
      const i0 = sp.findIndex((x) => x.r?.order === s.string && !x.r.held);
      const shown: number[] = [];
      let attack = 0;
      let settled = 0;
      for (let i = i0; i0 >= 0 && i < sp.length; i++) {
        const r = sp[i].r;
        if (!r) fails.push(`s${s.string}: gap at +${(sp[i].time - s.onset).toFixed(2)} s`);
        else if (r.held) {
          held++;
          break;
        } else if (r.order !== s.string) fails.push(`s${s.string}: shows s${r.order} at +${(sp[i].time - s.onset).toFixed(2)} s`);
        else {
          if (shown.length) {
            const d = Math.abs(r.cents - shown[shown.length - 1]);
            hopsCounted++;
            if (d > 1) over1++;
            if (sp[i].time - sp[i0].time < ATTACK_SECONDS) attack = Math.max(attack, d);
            else settled = Math.max(settled, d);
          }
          shown.push(r.cents);
        }
      }
      attackWorst = Math.max(attackWorst, attack);
      settledWorst = Math.max(settledWorst, settled);
      [2, REVERSAL_HALF, 12].forEach((h, k) => (reversals[k] = Math.max(reversals[k], reversal(shown, h))));
      if (attack > MAX_ATTACK_STEP) fails.push(`s${s.string}: attack |Δ| ${attack.toFixed(2)}`);
      if (settled > MAX_STEP) fails.push(`s${s.string}: |Δ| ${settled.toFixed(2)}`);
      rows.push(`s${s.string} ${attack.toFixed(1)}/${settled.toFixed(1)}/${reversal(shown, 12).toFixed(1)} (${shown.length})`);
    }
    console.info(
      `[BV-16 track] T9 smoothed |Δ| per hop, attack (first ${ATTACK_SECONDS} s) / after / reversal ±256 ms (hops shown):\n  ${rows.join('  ')}\n  ` +
        `worst attack ${attackWorst.toFixed(2)} c, after ${settledWorst.toFixed(2)} c; hops with |Δ| > 1 c: ${over1}/${hopsCounted}; ` +
        `reversal (back-and-forth) within ±43 / ±107 / ±256 ms: ${reversals.map((v) => v.toFixed(2)).join(' / ')} c; held before the next string: ${held}/21`,
    );
    expect(reversals[1]).toBeLessThanOrEqual(MAX_REVERSAL);
    expect(fails).toEqual([]);
  });

  it(
    'T9: the raw estimator (no lock, ±600 c around the true string, refined) never leaves that string while shown',
    () => {
      const rate = take.sampleRate;
      const w = windowSize(rate);
      const hop = hopSize(rate);
      const wrong: string[] = [];
      let n = 0;
      for (const s of truth) {
        const sp = span(s);
        const i0 = sp.findIndex((x) => x.r?.order === s.string && !x.r.held);
        const iHeld = sp.findIndex((x, i) => i > i0 && !!x.r?.held);
        const until = iHeld < 0 ? sp[sp.length - 1]?.time : sp[iHeld].time;
        if (i0 < 0 || until === undefined) continue;
        const on = Math.round(s.onset * rate);
        for (let end = Math.round(sp[i0].time * rate); end <= Math.round(until * rate); end += hop) {
          const r = pitchNear(take.samples.subarray(Math.max(on, end - rate / 2), end), rate, w, target(s.string).targetHz);
          if (!r) continue;
          n++;
          if (nearest(r.hz) !== s.string) wrong.push(`s${s.string} +${(end / rate - s.onset).toFixed(2)} s: s${nearest(r.hz)}`);
        }
      }
      console.info(
        `[BV-16 track] T9 raw ±600 c: ${n} hops, off the string ${wrong.length}${wrong.length ? `: ${wrong.slice(0, 10).join(', ')}` : ''}`,
      );
      expect(wrong).toEqual([]);
    },
    SLOW,
  );

  it('hold (T11): a held reading repeats the last shown one until a reading comes back; the next string clears it', () => {
    let runs = 0;
    let strings = 0;
    for (const s of truth.slice(0, -1)) {
      const sp = span(s);
      const i0 = steps.indexOf(sp[0]);
      let last: TunerReading | null = steps[i0 - 1]?.r ?? null;
      if (last?.held) last = { ...last, held: false };
      let heldHere = false;
      for (const x of sp) {
        if (x.r?.held) {
          expect(last, `s${s.string} +${(x.time - s.onset).toFixed(2)} s`).not.toBeNull();
          if (!heldHere) runs++;
          heldHere = true;
          expect(x.r).toEqual({ ...last!, held: true });
        } else if (x.r) {
          last = x.r;
          heldHere = false;
        }
      }
      if (sp.at(-1)?.r?.held) strings++;
      const next = truth[s.string];
      expect(firstOn(steps, next.onset, next.string)!.time - next.onset).toBeLessThanOrEqual(0.1);
    }
    console.info(`[BV-16 track] hold: ${strings}/20 strings held when the next one is plucked (${runs} held runs)`);
    expect(strings).toBeGreaterThan(0);
  });

  it('T23: cost per hop / per second of audio (logged)', () => {
    const hops = take.samples.length / hopSize(take.sampleRate);
    console.info(
      `[BV-16 track] T23 cost: ${(costMs / hops).toFixed(2)} ms per hop (${((1000 * hopSize(take.sampleRate)) / take.sampleRate).toFixed(1)} ms of audio), ` +
        `${(costMs / take.duration).toFixed(1)} ms per second of audio (${((100 * costMs) / 1000 / take.duration).toFixed(1)} % of a core)`,
    );
    expect(costMs / take.duration).toBeLessThan(500);
  });

  it(
    'T10: s11 plucked 0.5 s after s9 (s9 ringing) → the lock moves ≤ 100 ms after the second onset; also at −6 dB',
    () => {
      const s9 = truth[8];
      const s11 = truth[10];
      const pre = 0.3;
      const a = cut(take, s9.onset - pre, s9.onset + 2);
      const b = cut(take, s11.onset - 0.01, s11.onset + 1.5);
      const at = Math.round((pre + 0.5 - 0.01) * take.sampleRate);
      const rows: string[] = [];
      for (const gain of [1, 0.5]) {
        const mix = a.slice();
        for (let i = 0; i < b.length && at + i < mix.length; i++) mix[at + i] += gain * b[i];
        const st = feed(mix, take.sampleRate);
        const before = st.filter((x) => x.time < pre + 0.5 && x.r);
        expect(before.at(-1)?.r?.order, `gain ${gain}: s9 locked first`).toBe(9);
        const moved = firstOn(st, pre + 0.5, 11);
        const ms = moved ? (moved.time - pre - 0.5) * 1000 : Infinity;
        rows.push(`${gain === 1 ? '0 dB' : '−6 dB'}: ${ms.toFixed(0)} ms`);
        expect(ms, `gain ${gain}`).toBeLessThanOrEqual(100);
        expect(st.filter((x) => x.time > moved!.time && x.r && x.r.order !== 11).length, `gain ${gain}: stays on s11`).toBe(0);
      }
      console.info(`[BV-16 track] T10 s9 → s11 after 0.5 s, lock moved: ${rows.join(', ')}`);
    },
    SLOW,
  );

  it('T17: s11 shifted to its target + 60 c reads as its semitone neighbour s12 ≈ −40 c', () => {
    const s11 = truth[10];
    const ratio = (target(11).targetHz * 2 ** (60 / 1200)) / s11.hz;
    const x = resample(cut(take, s11.onset - 0.3, s11.onset + 2), ratio);
    const st = feed(x, take.sampleRate);
    const expected = 60 - cents(target(12).targetHz, target(11).targetHz);
    const i12 = st.findIndex((s) => s.r?.order === 12);
    expect(st.some((s) => s.r?.order === 11)).toBe(false);
    const shown = st.slice(i12).filter((s) => s.r && !s.r.held);
    expect(shown.length).toBeGreaterThan(10);
    for (const s of shown) expect(s.r!.order).toBe(12);
    const settled = shown.filter((s) => s.time >= 0.3 / ratio + 0.8).map((s) => s.r!.cents);
    const m = median(settled);
    console.info(`[BV-16 track] T17 s11 +60 c → s12 ${signed(m)} c (expected ${signed(expected)}), ${settled.length} readings after 0.8 s`);
    expect(Math.abs(m - expected)).toBeLessThanOrEqual(8);
  });

  it('«Вручну» on s9 while s11 sounds: null or within ±600 c of s9, never s11 or its target', () => {
    const s11 = truth[10];
    const st = feed(cut(take, s11.onset - 0.3, s11.onset + 2.5), take.sampleRate, { kind: 'manual', order: 9 });
    let shown = 0;
    for (const s of st) {
      if (!s.r) continue;
      shown++;
      expect(s.r.order).toBe(9);
      expect(s.r.targetHz).toBe(target(9).targetHz);
      expect(Math.abs(s.r.cents)).toBeLessThanOrEqual(600);
    }
    console.info(
      `[BV-16 track] «Вручну» s9 on s11: ${shown}/${st.length} chunks with a reading, last ${st.at(-1)?.r ? signed(st.at(-1)!.r!.cents) : '—'} c`,
    );
  });

  it('44.1 kHz (take resampled): T8 ≤ 100 ms on all 21 plucks (per string logged)', () => {
    const rate = 44100;
    const delays: number[] = [];
    for (const s of truth) {
      const seg = resample(cut(take, s.onset - 0.5, s.onset + 0.4), take.sampleRate / rate);
      const first = firstOn(feed(seg, rate), 0.5, s.string);
      delays.push(first ? (first.time - 0.5) * 1000 : Infinity);
    }
    console.info(
      `[BV-16 track] T8 44.1 kHz: max ${Math.max(...delays).toFixed(0)} ms, median ${median(delays).toFixed(0)} ms ` +
        `(${delays.filter((d) => d > 100).length} over 100 ms): ${delays.map((d) => d.toFixed(0)).join(' ')}`,
    );
    expect(Math.max(...delays)).toBeLessThanOrEqual(100);
  });

  it(
    'chunk size never changes a reading on the take (s8…s12, 1024 / 128 / 1000)',
    () => {
      const x = cut(take, 22, 37);
      const hop = hopSize(take.sampleRate);
      const byHop = (chunk: number) => {
        const m = new Map<number, TunerReading | null>();
        for (const s of feed(x, take.sampleRate, { kind: 'auto' }, chunk))
          m.set(Math.floor(Math.round(s.time * take.sampleRate) / hop), s.r);
        return m;
      };
      const ref = byHop(128);
      for (const chunk of [1024, 1000]) for (const [h, r] of byHop(chunk)) expect(r, `chunk ${chunk}, hop ${h}`).toEqual(ref.get(h));
    },
    SLOW,
  );
});

describe.skipIf(!existsSync(CHORDS))('tuner tracker: chords.wav (T19)', () => {
  it(
    'no NaN; «Авто» names a string of the rolled chord (rate logged, not gated)',
    () => {
      const take = decodeWav(repoFile(CHORDS));
      const truth = readJson<{ notes: { string: number; onset: number; cluster: number }[]; ignore: { start: number; end: number }[] }>(
        `${SPIKE_S3_DIR}/truth/chords.truth.json`,
      );
      const st = feed(take.samples, take.sampleRate);
      for (const s of st) if (s.r) for (const v of [s.r.hz, s.r.cents, s.r.targetHz]) expect(Number.isFinite(v)).toBe(true);
      const clusters = new Map<number, { strings: Set<number>; last: number }>();
      for (const n of truth.notes) {
        const c = clusters.get(n.cluster) ?? { strings: new Set<number>(), last: 0 };
        c.strings.add(n.string);
        c.last = Math.max(c.last, n.onset);
        clusters.set(n.cluster, c);
      }
      let hit = 0;
      let named = 0;
      let total = 0;
      const rows: string[] = [];
      for (const [i, c] of clusters) {
        for (const dt of [0.15, 0.5, 1]) {
          const t = c.last + dt;
          if (truth.ignore.some((g) => t >= g.start && t <= g.end)) continue;
          const r = st.find((s) => s.time >= t)?.r;
          total++;
          const ok = !!r && !r.held && c.strings.has(r.order);
          if (ok) hit++;
          if (r && c.strings.has(r.order)) named++;
          if (dt === 0.5) rows.push(`#${i} ${r ? `s${r.order}${r.held ? 'h' : ''}` : '—'}${ok ? '' : '✗'}`);
        }
      }
      console.info(
        `[BV-16 track] T19 chords: «Авто» shows a chord string ${hit}/${total}, names one incl. held ${named}/${total} (at +0.15/+0.5/+1 s after each roll); at +0.5 s: ${rows.join(' ')}`,
      );
      expect(total).toBeGreaterThan(0);
    },
    SLOW,
  );
});

describe.skipIf(!existsSync(FREE))('tuner tracker: free-play.wav', () => {
  it(
    'no NaN, strings 1…21 only; cost logged (T23)',
    () => {
      const take = decodeWav(repoFile(FREE));
      const t0 = performance.now();
      const st = feed(take.samples, take.sampleRate);
      const ms = performance.now() - t0;
      const orders = new Set<number>();
      for (const s of st) {
        if (!s.r) continue;
        for (const v of [s.r.hz, s.r.cents, s.r.targetHz]) expect(Number.isFinite(v)).toBe(true);
        expect(Number.isInteger(s.r.order) && s.r.order >= 1 && s.r.order <= 21).toBe(true);
        orders.add(s.r.order);
      }
      const hops = take.samples.length / hopSize(take.sampleRate);
      console.info(
        `[BV-16 track] free-play ${take.duration.toFixed(0)} s: ${st.filter((s) => s.r).length}/${st.length} chunks with a reading, ${orders.size} strings named; ` +
          `cost ${(ms / hops).toFixed(2)} ms per hop, ${(ms / take.duration).toFixed(1)} ms per second of audio`,
      );
    },
    SLOW,
  );
});
