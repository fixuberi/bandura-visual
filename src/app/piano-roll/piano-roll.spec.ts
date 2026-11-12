import { myBandura } from '../../core/instrument';
import { fixture } from '../../core/fixtures/load';
import { importMusicXml } from '../../core/score';
import { buildTimeline } from '../../core/timeline';
import { MISSING_ROW_LABEL, buildRollModel } from './model/roll-model';
import { buildVoiceLane, pitchY } from './model/voice-lane';
import { followWindow, firstVisible, tickStep, timeOf, xOf } from './view/time-window';

describe('roll model', () => {
  it('has a row per string, treble on top, and «поза строєм» last', () => {
    const { rows, notes } = buildRollModel(myBandura, null);
    expect(rows.length).toBe(22);
    expect(rows[0].label).toBe('21 ре');
    expect(rows[20].label).toBe('1 Ре');
    expect(rows[21]).toEqual({ label: MISSING_ROW_LABEL, kind: 'missing' });
    expect(notes).toEqual([]);
  });

  it('places events on their string row, missing notes in seconds on the last row, hands kept', () => {
    const score = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    const timeline = buildTimeline(score, myBandura);
    const model = buildRollModel(myBandura, { score, timeline });

    const missing = model.notes.filter((n) => n.missing);
    expect(missing.length).toBe(1);
    expect(missing[0].row).toBe(21);
    expect(missing[0].t0).toBeCloseTo(0.75); // 2nd quarter at ♩ = 80
    expect(model.notes.filter((n) => !n.missing).every((n) => n.row < 21)).toBe(true);
    expect(model.notes.some((n) => n.hand === 'L')).toBe(true);
    expect(model.notes.map((n) => n.t0)).toEqual([...model.notes.map((n) => n.t0)].sort((a, b) => a - b));
  });

  it('marks grace notes', () => {
    const score = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    const model = buildRollModel(myBandura, { score, timeline: buildTimeline(score, myBandura) });
    expect(model.notes.filter((n) => n.grace).length).toBe(3);
  });
});

describe('time window', () => {
  it('follows the playhead at 20 % and clamps at both ends', () => {
    expect(followWindow(0, 60, 76, 1000, 100).start).toBe(0);
    expect(followWindow(30, 60, 76, 1000, 100).start).toBeCloseTo(28);
    expect(followWindow(59, 60, 76, 1000, 100).start).toBeCloseTo(50.5);
    expect(followWindow(2, 3, 76, 1000, 100).start).toBe(0);
  });

  it('converts x ↔ time both ways', () => {
    const w = followWindow(30, 60, 76, 1000, 100);
    expect(timeOf(w, xOf(w, 31.25))).toBeCloseTo(31.25);
  });

  it('keeps ruler ticks at least 60 px apart', () => {
    expect(tickStep(100)).toBe(1);
    expect(tickStep(20)).toBe(5);
  });
});

describe('voice lane', () => {
  const ev = (tOn: number, tOff: number, pitchMidi: number) => ({ noteId: `n${tOn}`, pitchMidi, tOn, tOff });

  it('is absent without a melody (chords demo)', () => {
    const score = importMusicXml(fixture('musicxml/grace-and-tuplets.musicxml'));
    const timeline = buildTimeline(score, myBandura);
    expect(timeline.melody.length).toBe(0);
    expect(buildRollModel(myBandura, { score, timeline }).voice).toBeNull();
    expect(buildVoiceLane([])).toBeNull();
  });

  it('axis spans the melody range ± 1 semitone, at least a fifth wide', () => {
    const lane = buildVoiceLane([ev(0, 1, 60), ev(1, 2, 72)])!;
    expect([lane.lowMidi, lane.highMidi]).toEqual([59, 73]);
    const narrow = buildVoiceLane([ev(0, 1, 60)])!;
    expect(narrow.highMidi - narrow.lowMidi).toBeGreaterThanOrEqual(7);
    expect(pitchY(lane, 73, 10, 56)).toBeLessThan(pitchY(lane, 59, 10, 56));
  });

  it('is built from the demo score, sorted, and extends the roll duration', () => {
    const score = importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
    const timeline = buildTimeline(score, myBandura);
    const model = buildRollModel(myBandura, { score, timeline });
    expect(model.voice!.notes.length).toBe(timeline.melody.length);
    expect(model.duration).toBeGreaterThanOrEqual(model.voice!.duration);
  });

  it('shares the visible-window search with the rows', () => {
    const items = [{ t0: 0 }, { t0: 5 }, { t0: 9 }];
    expect(firstVisible(items, 1, 6)).toBe(1);
    expect(firstVisible(items, 4, 6)).toBe(1);
    expect(firstVisible(items, 0, 100)).toBe(3);
  });
});
