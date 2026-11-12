/**
 * The voice part (F16) on a sopilka (Ukrainian fipple flute): a small polyphonic pool of sustained notes.
 *
 * One note = sine at the given Hz + weak 2nd/3rd harmonics (hollow, flute-like) + breath noise through a
 * band-pass around ~2.5 × f0 (stronger on the attack, a little all the time) × a one-pole envelope:
 * attack ≈ 45 ms to 95 %, release ≈ 80 ms to −40 dB (fast release ≈ 20 ms when the voice is switched off).
 * Vibrato ≈ 5 Hz, ±5 cents, fades in from 0.2 s, so short notes stay straight. Every change of level is gradual:
 * no clicks at on/off. Unlike a pluck the note holds until noteOff.
 *
 * Pool: POLY voices; a note takes a free one, else the quietest releasing one, else the oldest. A taken voice
 * keeps its phase and level (pitch glides into the new note), so stealing does not click either.
 *
 * Runs inside the worklet: `createSopilka` MUST stay self-contained (no outer identifiers, no imports). It is
 * stringified by worklet/source.ts. Allocation happens only here, at creation; noteOn/noteOff/render allocate
 * nothing.
 */
export interface Sopilka {
  /** Start note `id` (any integer ≥ 0, e.g. the melody event index) at `hz`; amp = sustained tone peak. */
  noteOn(id: number, hz: number, amp: number): void;
  /** Release note `id` if it still holds. */
  noteOff(id: number): void;
  /** Release every note; `fast` = the voice was switched off. */
  releaseAll(fast: boolean): void;
  /** Add samples into out[from, to). */
  render(out: Float32Array, from: number, to: number): void;
  isActive(): boolean;
}

export function createSopilka(sampleRate: number): Sopilka {
  const POLY = 6;
  const ATTACK_TAU = 0.015; // s; 3τ ≈ 45 ms
  const RELEASE_TAU = 0.017; // s; −40 dB after ≈ 80 ms
  const FAST_TAU = 0.005; // s; switched off
  const SILENT = 1e-4;
  const H2 = 0.12;
  const H3 = 0.05;
  const BREATH = 0.15; // sustained noise (band-passed, ≈ −30 dB under the tone)
  const BREATH_ATTACK = 0.6; // extra noise at the very start (≈ −15 dB), decays in BREATH_DECAY
  const BREATH_DECAY = 0.05; // s
  const VIB_HZ = 5.2;
  const VIB_CENTS = 5;
  const VIB_DELAY = 0.2; // s
  const VIB_RAMP = 0.3; // s
  const TWO_PI = 2 * Math.PI;

  const coef = (tau: number) => 1 - Math.exp(-1 / (tau * sampleRate));
  const attackK = coef(ATTACK_TAU);
  const releaseK = coef(RELEASE_TAU);
  const fastK = coef(FAST_TAU);
  const breathDecay = Math.exp(-1 / (BREATH_DECAY * sampleRate));
  const breathK = coef(0.003);
  const vibStep = (TWO_PI * VIB_HZ) / sampleRate;
  const vibDepth = (VIB_CENTS / 1200) * Math.LN2; // 2^(c/1200) ≈ 1 + c·ln2/1200
  const vibDelay = Math.round(VIB_DELAY * sampleRate);
  const vibRamp = 1 / (VIB_RAMP * sampleRate);

  const id = new Int32Array(POLY).fill(-1); // holding note id; -1 = free or releasing
  const busy = new Uint8Array(POLY);
  const target = new Float64Array(POLY); // 1 while holding, 0 when released
  const k = new Float64Array(POLY); // envelope coefficient towards target
  const env = new Float64Array(POLY);
  const gain = new Float64Array(POLY);
  const phase = new Float64Array(POLY); // radians of the fundamental
  const inc = new Float64Array(POLY); // radians per sample at the written pitch
  const age = new Int32Array(POLY); // samples since noteOn
  const boost = new Float64Array(POLY); // attack breath on top of BREATH, decaying
  const breath = new Float64Array(POLY); // breath level, follows BREATH + boost smoothly (a stolen voice: no step)
  const bpF = new Float64Array(POLY); // state-variable band-pass: tuning, low, band
  const bpLow = new Float64Array(POLY);
  const bpBand = new Float64Array(POLY);
  let rng = 0x2545f491;

  const pick = (): number => {
    let best = -1;
    for (let v = 0; v < POLY; v++) if (!busy[v]) return v;
    for (let v = 0; v < POLY; v++) if (id[v] < 0 && (best < 0 || env[v] < env[best])) best = v;
    if (best >= 0) return best;
    best = 0;
    for (let v = 1; v < POLY; v++) if (age[v] > age[best]) best = v;
    return best;
  };

  return {
    noteOn(note, hz, amp) {
      if (!(hz > 0) || hz >= sampleRate / 2) return;
      const v = pick();
      if (!busy[v]) {
        phase[v] = 0;
        env[v] = 0;
        bpLow[v] = 0;
        bpBand[v] = 0;
        breath[v] = BREATH + BREATH_ATTACK;
      }
      busy[v] = 1;
      id[v] = note;
      gain[v] = amp;
      target[v] = 1;
      k[v] = attackK;
      inc[v] = (TWO_PI * hz) / sampleRate;
      age[v] = 0;
      boost[v] = BREATH_ATTACK;
      const fc = Math.min(Math.max(2.5 * hz, 1200), 0.2 * sampleRate);
      bpF[v] = 2 * Math.sin((Math.PI * fc) / sampleRate);
    },
    noteOff(note) {
      for (let v = 0; v < POLY; v++) {
        if (id[v] !== note) continue;
        id[v] = -1;
        target[v] = 0;
        k[v] = releaseK;
      }
    },
    releaseAll(fast) {
      for (let v = 0; v < POLY; v++) {
        if (!busy[v]) continue;
        id[v] = -1;
        target[v] = 0;
        if (fast || k[v] !== fastK) k[v] = fast ? fastK : releaseK;
      }
    },
    render(out, from, to) {
      for (let v = 0; v < POLY; v++) {
        if (!busy[v]) continue;
        let e = env[v];
        let ph = phase[v];
        let a = age[v];
        let br = breath[v];
        let bo = boost[v];
        let low = bpLow[v];
        let band = bpBand[v];
        const t = target[v];
        const kk = k[v];
        const f = bpF[v];
        const step = inc[v];
        const g = gain[v];
        for (let i = from; i < to; i++) {
          e += (t - e) * kk;
          let vib = 0;
          if (a > vibDelay) {
            const ramp = (a - vibDelay) * vibRamp;
            vib = (ramp < 1 ? ramp : 1) * vibDepth * Math.sin((a - vibDelay) * vibStep);
          }
          ph += step * (1 + vib);
          if (ph > TWO_PI) ph -= TWO_PI;
          const tone = Math.sin(ph) + H2 * Math.sin(2 * ph) + H3 * Math.sin(3 * ph);
          rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
          const noise = rng / 2147483648 - 1;
          low += f * band;
          band += f * (noise - low - 0.8 * band); // Q ≈ 1.25
          bo *= breathDecay;
          br += (BREATH + bo - br) * breathK;
          out[i] += g * e * (tone + br * band);
          a++;
        }
        env[v] = e;
        phase[v] = ph;
        age[v] = a;
        breath[v] = br;
        boost[v] = bo;
        bpLow[v] = low;
        bpBand[v] = band;
        if (t === 0 && e < SILENT) busy[v] = 0;
      }
    },
    isActive() {
      for (let v = 0; v < POLY; v++) if (busy[v]) return true;
      return false;
    },
  };
}
