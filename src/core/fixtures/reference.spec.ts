import { createInstrument, MY_BANDURA } from '../instrument';
import { exportMusicXml, importMusicXml } from '../score';
import { buildTimeline } from '../timeline';
import { fixtureFiles, fixture } from './load';

const myBandura = createInstrument(MY_BANDURA);

/** Every real piece in fixtures/reference/ must import, build a Timeline and survive a MusicXML round trip. */
describe('reference pieces', () => {
  const files = fixtureFiles('reference');

  it('folder is ready (add *.musicxml to fixtures/reference/)', () => {
    expect(Array.isArray(files)).toBe(true);
  });

  for (const file of files) {
    it(`${file}: imports, plays, round-trips`, () => {
      const score = importMusicXml(fixture(file));
      const timeline = buildTimeline(score, myBandura);
      expect(score.notes.length).toBeGreaterThan(0);
      expect(timeline.events.length).toBeGreaterThan(0);
      console.info(`${file}: ${score.notes.length} notes, ${timeline.missing.length} without a string`);

      const again = importMusicXml(exportMusicXml(score));
      expect(again.notes.length).toBe(score.notes.length);
    });
  }
});
