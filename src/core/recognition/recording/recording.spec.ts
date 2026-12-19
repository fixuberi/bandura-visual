import { RECORDINGS_DIR, repoFile, SPIKE_S3_DIR } from '../../fixtures/load';
import { createInstrument, MY_BANDURA } from '../../instrument';
import { decodeWav, type Recording } from '../../recording';
import { Fraction, scoreFromJson, scoreToJson } from '../../score';
import { buildTimeline } from '../../timeline';
import { templateMatrix } from './calibration/model';
import { clusterWindows, matchTruth } from './evaluate/match-truth';
import {
  calibrateStrings,
  checkCalibration,
  MAX_NOTE_SECONDS,
  RECORDING_TEMPO,
  transcribeRecording,
  type CalibrationResult,
  type RecordingCalibration,
  type Transcription,
} from './index';

const myBandura = createInstrument(MY_BANDURA);

/**
 * MR.3 on the MR.0 recordings (WAV 24-bit, 48 kHz): the port must give what spike S3 gave (its outputs are in git),
 * and the gate: «Акорди» strict ≥ 80 % (string + onset ±50 ms) against the hand-made truth.
 */
const SLOW = 120_000;
const wav = (name: string): Recording => decodeWav(repoFile(`${RECORDINGS_DIR}/${name}.wav`));
const json = <T>(path: string): T => JSON.parse(new TextDecoder().decode(repoFile(`${SPIKE_S3_DIR}/${path}`))) as T;

interface SpikeNotes {
  notes: { string: number; onset: number }[];
}
interface Truth {
  notes: { string: number; onset: number; cluster: number }[];
  ignore: { start: number; end: number }[];
}

describe('recording → strings (method B, spike S3)', () => {
  let strings: Recording;
  let result: CalibrationResult;
  let cal: RecordingCalibration;

  beforeAll(() => {
    strings = wav('strings-1-21');
    const t0 = performance.now();
    result = calibrateStrings(strings.samples, strings.sampleRate, myBandura);
    console.info(`[MR.3] калібрування: ${((performance.now() - t0) / 1000).toFixed(2)} с на ${strings.duration.toFixed(1)} с запису`);
    cal = result.calibration!;
  }, SLOW);

  describe('calibration (strings-1-21.wav)', () => {
    const spike = json<{ strings: { string: number; onset: number; hz: number }[] }>('out/calibration.json');

    it('finds 21 plucks in order, every string within ±100 cents, pitches rising', () => {
      expect(result.problems).toEqual([]);
      expect(result.strings.map((s) => s.order)).toEqual(spike.strings.map((s) => s.string));
      expect(result.strings.every((s) => s.ok)).toBe(true);
      for (let i = 1; i < result.strings.length; i++) expect(result.strings[i].hz!).toBeGreaterThan(result.strings[i - 1].hz!);
    });

    it('matches the spike: same plucks (±1 ms), same Hz (< 1 cent)', () => {
      result.strings.forEach((s, i) => {
        expect(Math.abs(s.onset! - spike.strings[i].onset)).toBeLessThanOrEqual(0.001 + 1e-9);
        expect(Math.abs(1200 * Math.log2(s.hz! / spike.strings[i].hz))).toBeLessThan(1);
      });
    });

    it('suggests the stored note for every string (BV-13), no clashes', () => {
      expect(result.strings.map((s) => s.suggested?.writtenMidi)).toEqual(MY_BANDURA.strings.map((s) => s.writtenMidi));
      expect(result.strings.map((s) => s.writtenMidi)).toEqual(MY_BANDURA.strings.map((s) => s.writtenMidi));
      expect(result.strings.some((s) => s.suggested?.clash)).toBe(false);
    });

    it('is versioned plain data: JSON round-trip, templates normalised, preset Hz untouched', () => {
      const back = checkCalibration(JSON.parse(JSON.stringify(cal)));
      expect(back).toEqual(cal);
      expect(cal).toMatchObject({ version: 1, instrumentId: 'my-bandura', sampleRate: 48000, grid: { hzStep: 48000 / 4096 } });
      for (const s of cal.strings) expect(Math.hypot(...s.template)).toBeCloseTo(1, 9);
      expect(myBandura.strings[1].hz).toBe(MY_BANDURA.strings[1].referenceHz); // measured 80.2 Hz, the preset stays
      expect(() => checkCalibration({ ...cal, version: 2 })).toThrow(/версія/);
    });

    it('templates follow the Hz grid at another sample rate', () => {
      const same = templateMatrix(cal, 48000, 4096, 5, 341);
      expect(same.rows).toBe(22);
      expect(same.matrix[3 * same.bins + 20]).toBeCloseTo(cal.strings[3].template[20], 12);
      const other = templateMatrix(cal, 44100, 4096, 5, 371);
      for (let r = 0; r < other.rows; r++) {
        let norm = 0;
        for (let b = 0; b < other.bins; b++) norm += other.matrix[r * other.bins + b] ** 2;
        expect(Math.sqrt(norm)).toBeCloseTo(1, 9);
      }
    });

    it('measures against referenceHz: an instrument already playing this calibration gives the same result (critic #1)', () => {
      const tuned = createInstrument(MY_BANDURA, cal);
      expect(tuned.strings[1].hz).toBe(cal.strings[1].hz); // plays the measured 80.2 Hz …
      expect(tuned.strings[1].referenceHz).toBe(MY_BANDURA.strings[1].referenceHz); // … the reference stays the preset's
      const again = calibrateStrings(strings.samples, strings.sampleRate, tuned);
      expect(again.strings).toEqual(result.strings);
      expect(again.calibration).toEqual(cal);
    }, SLOW);

    it('rejects a take that is not «1 → 21» (too short; played backwards)', () => {
      const short = calibrateStrings(strings.samples.subarray(0, 20 * 48000), 48000, myBandura);
      expect(short.calibration).toBeNull();
      expect(short.problems[0]).toMatch(/Знайдено \d+ щипків замість 21/);
      const reversed = calibrateStrings(strings.samples.slice().reverse(), 48000, myBandura);
      expect(reversed.calibration).toBeNull();
      expect(reversed.problems.length).toBeGreaterThan(0);
    }, SLOW);
  });

  describe('transcription', () => {
    const run = (name: string): Transcription => {
      const rec = name === 'strings-1-21' ? strings : wav(name);
      const t0 = performance.now();
      const tr = transcribeRecording(rec.samples, rec.sampleRate, cal, { instrument: myBandura, title: name });
      const sec = (performance.now() - t0) / 1000;
      console.info(`[MR.3] ${name}: ${tr.onsets.length} нот за ${sec.toFixed(2)} с на ${tr.audioSeconds.toFixed(1)} с (${((sec / tr.audioSeconds) * 60).toFixed(2)} с/хв)`);
      return tr;
    };
    const sameAsSpike = (tr: Transcription, name: string) => {
      const spike = json<SpikeNotes>(`out/tpl-default/${name}.notes.json`).notes;
      const near = matchTruth(spike, tr.onsets, [], 0.0015);
      console.info(`[MR.3] ${name} проти спайка: ${near.found} з ${spike.length} (±1,5 мс), у нас ${tr.onsets.length}`);
      expect(near.found).toBeGreaterThanOrEqual(Math.floor(spike.length * 0.98));
      expect(Math.abs(tr.onsets.length - spike.length)).toBeLessThanOrEqual(Math.ceil(spike.length * 0.02));
    };

    it('«Акорди»: strict ≥ 80 % against the truth; the same notes as the spike', () => {
      const tr = run('chords');
      const truth = json<Truth>('truth/chords.truth.json');
      const strict = matchTruth(truth.notes, tr.onsets, truth.ignore);
      const cluster = matchTruth(truth.notes, tr.onsets, truth.ignore, 0.05, clusterWindows(truth.notes));
      console.info(
        `[MR.3] «Акорди»: strict ${strict.found}/${strict.total} = ${strict.foundPct}%, зайвих ${strict.extra}, cluster ${cluster.foundPct}%, |похибка| медіана ${strict.errMedianMs} мс`,
      );
      expect(strict.foundPct).toBeGreaterThanOrEqual(80);
      sameAsSpike(tr, 'chords');
    }, SLOW);

    it('strings-1-21: every pluck of the calibration take is found (21/21), extras only logged', () => {
      const tr = run('strings-1-21');
      const plucks = cal.strings.map((s) => ({ string: s.order, onset: s.onset }));
      const r = matchTruth(plucks, tr.onsets);
      console.info(`[MR.3] strings-1-21: ${r.found}/21, зайвих ${r.extra}`);
      expect(r.found).toBe(21);
      sameAsSpike(tr, 'strings-1-21');

      // The Score: free time, one bandura part, every note back on its string.
      const { score } = tr;
      expect(score).toMatchObject({ source: 'recording', tempoBpm: RECORDING_TEMPO, title: 'strings-1-21' });
      expect(score.parts).toEqual([{ id: 'P1', name: 'Бандура', role: 'bandura' }]);
      expect(score.systems).toHaveLength(1);
      expect(Fraction.toNumber(score.systems[0].end)).toBeCloseTo(strings.duration, 2);
      const timeline = buildTimeline(score, myBandura);
      expect(timeline.missing).toEqual([]);
      expect(timeline.events).toHaveLength(score.notes.length);
      expect(score.notes.every((n) => Fraction.toNumber(n.duration) > 0 && Fraction.toNumber(n.duration) <= MAX_NOTE_SECONDS)).toBe(true);
      const first = timeline.events.find((e) => e.stringId === 's1')!;
      expect(first.tOn).toBeCloseTo(cal.strings[0].onset, 1);
      expect(scoreFromJson(scoreToJson(score))).toEqual(score);
    }, SLOW);
  });
});
