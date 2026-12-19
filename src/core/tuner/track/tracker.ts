import type { TunerTarget } from '../../instrument';
import { estimatePitch, KEY_MAX, MIN_CLARITY } from '../pitch/estimate';
import { refinePitch, REFINE_MAX_SECONDS } from '../pitch/refine';
import { searchRange, SEARCH_MARGIN_CENTS, windowSize } from '../pitch/search';
import { NewString } from './new-string';
import { OnsetDetector } from './onset';
import { Ring } from './ring';

/**
 * One hop of the tuner (T4, T8–T11, T18, T22). `push` cuts the stream into fixed hops (HOP_48K scaled by the rate), so
 * no reading depends on how the caller chunks it. Each hop:
 *   1. pluck?   `OnsetDetector` (spectral flux). The hop's level rising ≥ RISE_DB over the hops before = a pluck of
 *               the same string too (re-pluck: the refine history restarts, a held reading is let go). Flux without a
 *               rise (finger noise, damping, a softer string over a ringing one) only starts a search in «Авто».
 *   2. which    «Авто», searching (no lock, or after an onset): the full-range `estimatePitch` (votes gate VOTE_CLARITY)
 *               → nearest target; the lock goes to a target named LOCK_HOPS hops in a row. While the locked string
 *               still shows (it rings), a full-range candidate must sit within DRIFT_CENTS of its target and, without a
 *               level rise, not be a harmonic of the reading; when it is missing or names the old string, `NewString`
 *               (partials that rose since the onset) names the candidate, and a lock won that way reads «mixed».
 *               During the search the reading follows the old string only within SAME_CENTS (no flash of the next
 *               string against the old target); a search that never agrees ends after SEARCH_HOPS (false onset).
 *               Locked, no onset (T10 drift): a full-range candidate ≠ the lock for RELOCK_HOPS hops in a row, clarity ≥
 *               MIN_CLARITY, within DRIFT_CENTS of its target, not a harmonic of the reading → re-lock.
 *               «Вручну»: the chosen string, no lock logic.
 *   3. how far  solo: NSDF ±600 c around the target, its Hz moved towards `refinePitch` (history since the onset, ≤ 0.5 s)
 *               with a weight growing from 0 at REFINE_MIN to 1 at REFINE_MIN + REFINE_FADE after the onset (T22, see
 *               below); on the locking hop, if that NSDF is just under its gate, the vote's Hz. Mixed: the new string's
 *               own FFT peak within ±MIXED_CENTS of its target, while its partials stay risen.
 *   4. shown    cents = 1200·log2(hz / targetHz). EMA τ = TAU on the cents; the first reading after a lock change (or
 *               after a hold, or setTargets / setMode / reset) is raw. A re-pluck of the same string keeps the EMA (the
 *               attack shows as a smoothed rise). After ATTACK, a jump > JUMP_CENTS without an onset is skipped. No
 *               estimate (or only skipped ones) for HOLD_SECONDS → `held`: the last reading stays until the next pluck.
 * T22 as built: the refine starts AT the onset but fades in; starting it 150 ms later (NSDF until then) made a 10–18 c
 * step on stiff strings (s17: NSDF +12 c, refined −6 c) when it switched; the fade keeps the switch under the EMA.
 */
export const TRACK = {
  /** Hop at 48 kHz (21.3 ms, = one capture chunk), scaled by the rate. */
  HOP_48K: 1024,
  LOCK_HOPS: 2,
  /** Clarity gate of the full-range votes (the reading keeps MIN_CLARITY 0.85): string 1's attack sits at 0.85 ± 0.02. */
  VOTE_CLARITY: 0.75,
  SEARCH_HOPS: 12,
  RELOCK_HOPS: 4,
  /** A drift re-lock candidate must sit within this of its target (a mix's common period lands anywhere). */
  DRIFT_CENTS: 60,
  /** `mixedHz` search half-width around the target. */
  MIXED_CENTS: 100,
  /** `mixedHz` waits for this much history since the onset (a shorter FFT peak is wide and pulled by the attack). */
  MIXED_MIN_SECONDS: 0.05,
  TAU_SECONDS: 0.1,
  /** The gate closed this long in a row → held (shorter dips, e.g. s19 at +0.2 s, are not the string fading). */
  HOLD_SECONDS: 0.25,
  /** An onset with the hop's level this far over the quietest of the RISE_HOPS before it = a new pluck of the same string. */
  RISE_DB: 12,
  RISE_HOPS: 3,
  /** While searching, the reading follows only a pitch this close to it (the same string still ringing). */
  SAME_CENTS: 25,
  /** Refine history shorter than this → NSDF; the refine weight then grows linearly over REFINE_FADE_SECONDS. */
  REFINE_MIN_SECONDS: 0.03,
  REFINE_FADE_SECONDS: 0.15,
  /** After this long since the pluck / lock, a raw jump > JUMP_CENTS from the reading (no onset) is skipped as an outlier. */
  ATTACK_SECONDS: 0.3,
  JUMP_CENTS: 25,
  /** Recent level window. */
  LEVEL_SECONDS: 0.1,
  /** level() floor, dBFS. */
  LEVEL_FLOOR_DB: -100,
  /** A full-range candidate within this of k·f or f/k (k = 2, 3, 4) or 3f/2, 2f/3 of the locked pitch is not a new string. */
  HARMONIC_CENTS: 50,
} as const;

export type TunerMode = { readonly kind: 'auto' } | { readonly kind: 'manual'; readonly order: number };

export interface TunerReading {
  readonly order: number;
  /** Smoothed Hz (= targetHz · 2^(cents / 1200)). */
  readonly hz: number;
  /** Smoothed deviation from the target, cents. */
  readonly cents: number;
  readonly targetHz: number;
  /** The gate has closed (string faded): the last reading, kept until the next pluck. */
  readonly held: boolean;
}

export function hopSize(sampleRate: number): number {
  return Math.max(1, Math.round((TRACK.HOP_48K * sampleRate) / 48000));
}

const HARMONICS = [2, 3, 4, 1.5].flatMap((k) => [1200 * Math.log2(k), -1200 * Math.log2(k)]);

export class Tracker {
  readonly hop: number;
  private w = 0;
  private readonly ring: Ring;
  private readonly onset: OnsetDetector;
  private readonly newString: NewString;
  private readonly alpha: number;
  private readonly refineMin: number;
  private readonly refineFade: number;
  private readonly attack: number;
  private readonly holdHops: number;
  private readonly mixedMin: number;
  private readonly levelSamples: number;
  private pending = 0;

  private targets: readonly TunerTarget[] = [];
  private range = { minHz: 1, maxHz: 1 };
  private mode: TunerMode;

  private lock: TunerTarget | null = null;
  private searching = false;
  private searchHops = 0;
  private vote: { order: number; count: number } | null = null;
  private drift: { order: number; count: number } | null = null;
  private onsetAt = -Infinity;
  private searchAt = -Infinity;
  private searchPluck = false;
  /** The lock came from `NewString` (a string plucked over a ringing one): read by `mixedHz`. */
  private mixed = false;
  /** The full-range Hz of the hop that set the lock (that hop only). */
  private voteHz: number | null = null;
  private readonly hopDb: number[] = [];
  private fresh = true;
  private gated = 0;
  private smoothed: number | null = null;
  private current: TunerReading | null = null;

  constructor(
    readonly sampleRate: number,
    targets: readonly TunerTarget[],
    mode: TunerMode,
  ) {
    this.hop = hopSize(sampleRate);
    this.onset = new OnsetDetector(sampleRate, this.hop);
    this.newString = new NewString(sampleRate);
    this.alpha = 1 - Math.exp(-this.hop / sampleRate / TRACK.TAU_SECONDS);
    this.refineMin = Math.round(TRACK.REFINE_MIN_SECONDS * sampleRate);
    this.refineFade = Math.round(TRACK.REFINE_FADE_SECONDS * sampleRate);
    this.attack = Math.round(TRACK.ATTACK_SECONDS * sampleRate);
    this.mixedMin = Math.round(TRACK.MIXED_MIN_SECONDS * sampleRate);
    this.holdHops = Math.max(1, Math.round((TRACK.HOLD_SECONDS * sampleRate) / this.hop));
    this.levelSamples = Math.round(TRACK.LEVEL_SECONDS * sampleRate);
    this.mode = mode;
    // Room for the refine history plus the longest frame any bandura needs (lowest target ≥ 20 Hz).
    const longest = Math.max(
      windowSize(sampleRate, 20 / 2 ** (SEARCH_MARGIN_CENTS / 1200)),
      this.onset.frameSize,
      this.newString.frameSize + this.hop,
      this.levelSamples,
    );
    this.ring = new Ring(Math.round(REFINE_MAX_SECONDS * sampleRate) + longest);
    this.setTargets(targets);
  }

  push(x: Float32Array): void {
    let i = 0;
    while (i < x.length) {
      const n = Math.min(x.length - i, this.hop - this.pending);
      this.ring.push(x, i, i + n);
      i += n;
      this.pending += n;
      if (this.pending === this.hop) {
        this.pending = 0;
        this.step();
      }
    }
  }

  reading(): TunerReading | null {
    return this.current;
  }

  level(): number {
    const n = Math.min(this.levelSamples, this.ring.size);
    if (n === 0) return TRACK.LEVEL_FLOOR_DB;
    const x = this.ring.tail(n);
    let e = 0;
    for (let i = 0; i < n; i++) e += x[i] * x[i];
    const rms = Math.sqrt(e / n);
    return Math.max(TRACK.LEVEL_FLOOR_DB, 20 * Math.log10(rms + 1e-12));
  }

  setTargets(targets: readonly TunerTarget[]): void {
    if (targets.length === 0) throw new Error('createTuner: no targets');
    this.targets = [...targets].sort((a, b) => a.order - b.order);
    this.range = searchRange(this.targets);
    this.w = Math.min(windowSize(this.sampleRate, this.range.minHz), this.ring.capacity - Math.round(REFINE_MAX_SECONDS * this.sampleRate));
    this.restart();
  }

  setMode(mode: TunerMode): void {
    this.mode = mode;
    this.restart();
  }

  reset(): void {
    this.ring.clear();
    this.onset.reset();
    this.newString.clear();
    this.hopDb.length = 0;
    this.pending = 0;
    this.onsetAt = -Infinity;
    this.restart();
  }

  /** Targets or mode changed: no reading, no lock, smoothing restarts; what has been heard is kept. */
  private restart(): void {
    this.current = null;
    this.lock = null;
    this.mixed = false;
    this.searching = false;
    this.searchHops = 0;
    this.vote = null;
    this.drift = null;
    this.fresh = true;
    this.gated = 0;
    this.smoothed = null;
  }

  private target(order: number): TunerTarget | null {
    return this.targets.find((t) => t.order === order) ?? null;
  }

  private nearest(hz: number): TunerTarget {
    let best = this.targets[0];
    let d = Infinity;
    for (const t of this.targets) {
      const c = Math.abs(Math.log2(hz / t.targetHz));
      if (c < d) {
        d = c;
        best = t;
      }
    }
    return best;
  }

  private step(): void {
    const end = this.ring.end;
    const rise = this.hopRise();
    if (this.ring.size < Math.max(this.w, this.onset.frameSize)) return;

    if (this.onset.push(this.ring.tail(this.onset.frameSize))) {
      const pluck = rise >= TRACK.RISE_DB;
      if (this.mode.kind === 'auto') {
        this.searching = true;
        this.searchHops = 0;
        this.searchAt = end;
        this.searchPluck = pluck;
        if (this.ring.size >= this.newString.frameSize + this.hop)
          this.newString.start(this.ring.at(end - this.hop, this.newString.frameSize));
        else this.newString.clear();
        this.vote = null;
        this.drift = null;
      } else if (pluck) this.replucked(end);
    }

    const frame = this.ring.tail(this.w);
    if (this.mode.kind === 'manual') {
      const string = this.target(this.mode.order);
      if (string) this.read(frame, string, end, false);
      return;
    }
    const searching = this.choose(frame, end);
    if (this.lock) this.read(frame, this.lock, end, searching);
  }

  /** A new pluck of the string being read (level rise): the refine history restarts; a held reading is let go. */
  private replucked(at: number): void {
    this.onsetAt = at;
    if (this.current?.held) this.fresh = true;
  }

  /** dB of the newest hop over the quietest of the RISE_HOPS before it. */
  private hopRise(): number {
    const x = this.ring.tail(Math.min(this.hop, this.ring.size));
    let e = 0;
    for (let i = 0; i < x.length; i++) e += x[i] * x[i];
    const db = 10 * Math.log10(e / Math.max(1, x.length) + 1e-12);
    const before = this.hopDb.length ? Math.min(...this.hopDb) : TRACK.LEVEL_FLOOR_DB;
    this.hopDb.push(db);
    if (this.hopDb.length > TRACK.RISE_HOPS) this.hopDb.shift();
    return db - before;
  }

  /** «Авто»: update the lock. True = still searching after an onset (the reading only follows the same string). */
  private choose(frame: Float32Array, end: number): boolean {
    const full = estimatePitch(frame, this.sampleRate, this.range, KEY_MAX, TRACK.VOTE_CLARITY);
    let cand = full ? this.nearest(full.hz) : null;
    let fromRise = false;
    this.voteHz = null;
    if (this.searching || !this.lock) {
      this.searchHops++;
      // Another string still shows (not held): it rings, so the full range may see the mix.
      const ringing = !!this.lock && !!this.current && !this.current.held && this.current.order === this.lock.order;
      if (this.lock && ringing && cand && cand.order !== this.lock.order) {
        // Without a level rise, an octave / twelfth of what is read is the full range's harmonic error, not a pluck;
        // a mix's common period lands far from any target.
        if (
          (!this.searchPluck && isHarmonic(full!.hz, this.readHz())) ||
          Math.abs(1200 * Math.log2(full!.hz / cand.targetHz)) > TRACK.DRIFT_CENTS
        )
          cand = null;
      }
      if (this.lock && ringing) {
        // What rose since the onset is the new string (no period in the mix, or the old string named).
        if (this.searching && (!cand || cand.order === this.lock.order)) {
          const risen = this.newString.best(this.ring.tail(this.newString.frameSize), this.targets);
          if (risen) {
            cand = this.target(risen.order);
            fromRise = true;
          }
        }
      }
      if (cand && this.vote?.order === cand.order) this.vote.count++;
      else this.vote = cand ? { order: cand.order, count: 1 } : null;
      if (this.vote && cand && this.vote.count >= TRACK.LOCK_HOPS) {
        if (!fromRise && full) this.voteHz = full.hz;
        if (this.lock?.order !== cand.order) {
          this.mixed = fromRise;
          this.lock = cand;
          this.fresh = true;
          this.gated = 0;
          this.onsetAt = this.searching ? this.searchAt : -Infinity;
        } else {
          this.mixed = fromRise;
          if (this.searchPluck) this.replucked(this.searchAt);
        }
        this.searching = false;
        this.vote = null;
        return false;
      }
      if (this.searching && this.searchHops >= TRACK.SEARCH_HOPS) {
        this.searching = false;
        this.vote = null;
        if (this.searchPluck && this.lock) this.replucked(this.searchAt);
        // Not a new string: a mixed reading goes on against what rang before that onset.
        if (this.mixed) this.newString.restore();
        return false;
      }
      return this.searching;
    }
    // Locked: a string named by the full range for RELOCK_HOPS hops, not a harmonic of what is read (T10).
    const other =
      cand &&
      cand.order !== this.lock.order &&
      full!.clarity >= MIN_CLARITY &&
      Math.abs(1200 * Math.log2(full!.hz / cand.targetHz)) <= TRACK.DRIFT_CENTS &&
      !isHarmonic(full!.hz, this.readHz())
        ? cand
        : null;
    if (other && this.drift?.order === other.order) this.drift.count++;
    else this.drift = other ? { order: other.order, count: 1 } : null;
    if (other && this.drift && this.drift.count >= TRACK.RELOCK_HOPS) {
      this.lock = other;
      this.mixed = false;
      this.drift = null;
      this.fresh = true;
      this.gated = 0;
      this.onsetAt = end - TRACK.RELOCK_HOPS * this.hop;
    }
    return false;
  }

  /** The pitch being read: the reading's Hz on the locked string, else the lock's target. */
  private readHz(): number {
    return this.current && this.current.order === this.lock?.order ? this.current.hz : (this.lock?.targetHz ?? 1);
  }

  /** `guarded`: during a search, follow only a pitch within SAME_CENTS of the reading (not the next string's attack). */
  private read(frame: Float32Array, string: TunerTarget, end: number, guarded: boolean): void {
    // The hop that locks: if the ±600 c estimate is just under its gate, the full-range vote's Hz is the first reading.
    const hz = this.mixed ? this.mixedHz(string, end) : (this.soloHz(frame, string, end) ?? (this.fresh ? this.voteHz : null));
    if (hz === null) {
      this.gated++;
      if (this.current && !this.current.held && this.gated >= this.holdHops) this.current = { ...this.current, held: true };
      return;
    }
    if (this.current?.held && !this.fresh) return;
    const raw = 1200 * Math.log2(hz / string.targetHz);
    const same = !this.fresh && this.smoothed !== null && this.current?.order === string.order;
    if (guarded && (!same || Math.abs(raw - this.smoothed!) > TRACK.SAME_CENTS)) return;
    if (same && end - this.onsetAt > this.attack && Math.abs(raw - this.smoothed!) > TRACK.JUMP_CENTS) {
      this.gated++;
      if (this.gated >= this.holdHops) this.current = { ...this.current!, held: true };
      return;
    }
    this.gated = 0;
    this.smoothed = same ? this.smoothed! + this.alpha * (raw - this.smoothed!) : raw;
    this.fresh = false;
    const cents = this.smoothed;
    this.current = { order: string.order, hz: string.targetHz * 2 ** (cents / 1200), cents, targetHz: string.targetHz, held: false };
  }

  /** One string sounding: NSDF ±600 c around the target, refined (fading in over REFINE_FADE after REFINE_MIN). */
  private soloHz(frame: Float32Array, string: TunerTarget, end: number): number | null {
    const e = estimatePitch(frame, this.sampleRate, { priorHz: string.targetHz, cents: SEARCH_MARGIN_CENTS });
    if (!e) return null;
    const from = Math.max(this.onsetAt, end - Math.round(REFINE_MAX_SECONDS * this.sampleRate));
    const len = end - from;
    const refined = len >= this.refineMin ? refinePitch(this.ring.since(from), this.sampleRate, e.hz) : null;
    const weight = refined === null ? 0 : this.refineFade > 0 ? Math.min(1, (len - this.refineMin) / this.refineFade) : 1;
    return refined === null ? e.hz : e.hz * (refined / e.hz) ** weight;
  }

  /**
   * Locked on a string plucked over a ringing one (`NewString`): the NSDF sees the mix (no clear period, or the old
   * string inside ±600 c), so read the new string's own spectral peak within ±MIXED_CENTS of its target, while its
   * partials stay risen over what rang before the onset.
   */
  private mixedHz(string: TunerTarget, end: number): number | null {
    if (!this.newString.risen(this.ring.tail(this.newString.frameSize), string.targetHz)) return null;
    const from = Math.max(this.onsetAt, end - Math.round(REFINE_MAX_SECONDS * this.sampleRate));
    if (end - from < this.mixedMin) return null;
    return refinePitch(this.ring.since(from), this.sampleRate, string.targetHz, TRACK.MIXED_CENTS);
  }
}

function isHarmonic(hz: number, ref: number): boolean {
  const c = 1200 * Math.log2(hz / ref);
  return HARMONICS.some((h) => Math.abs(c - h) <= TRACK.HARMONIC_CENTS);
}
