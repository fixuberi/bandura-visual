import { readFileSync } from 'node:fs';
import { createInstrument, MY_BANDURA } from '../../core/instrument';
import { importMusicXml } from '../../core/score';
import { buildTimeline } from '../../core/timeline';
import { CHORDS } from './chords';

const myBandura = createInstrument(MY_BANDURA);

describe('chord sheet and the chords demo', () => {
  const timeline = buildTimeline(importMusicXml(readFileSync('public/demo/chords.musicxml', 'utf8')), myBandura);
  const order = new Map(myBandura.strings.map((s) => [s.id, s.order]));
  const ordersAt = (t: number) =>
    timeline.events.filter((e) => Math.abs(e.tOn - t) < 1e-6).map((e) => order.get(e.stringId)).sort((a, b) => a! - b!);
  const onsets = [...new Set(timeline.events.map((e) => e.tOn))];

  it('has every note on a string', () => {
    expect(timeline.missing).toEqual([]);
  });

  it('plays each chord string by string, then together, then all four as chords', () => {
    const blocks = onsets.map(ordersAt).filter((o) => o.length > 1);
    const shapes = CHORDS.map((c) => [...c.strings]);
    expect(blocks).toEqual([...shapes, ...shapes]);
    const singles = onsets.slice(0, 5).map(ordersAt).flat();
    expect(singles).toEqual(shapes[0]);
  });
});
