import { MY_BANDURA, createInstrument, type Instrument } from '../../core/instrument';
import { fixture } from '../../core/fixtures/load';
import { importMusicXml, type Score } from '../../core/score';
import { buildTimeline } from '../../core/timeline';
import { describeMissing } from './describe-missing';

const mine = createInstrument(MY_BANDURA);
/** Strings 7 (ре, 62) and 8 swap notes: on this bandura D4 has a string, but another one. */
const swapped = createInstrument({
  ...MY_BANDURA,
  id: 'swapped',
  strings: MY_BANDURA.strings.map((s) =>
    s.order === 7 ? { ...s, writtenMidi: MY_BANDURA.strings[7].writtenMidi } : s.order === 8 ? { ...s, writtenMidi: MY_BANDURA.strings[6].writtenMidi } : s,
  ),
});

const demo = () => importMusicXml(fixture('musicxml/voice-and-bandura.musicxml'));
const idOf = (s: Score, midi: number) => s.notes.find((n) => n.partId === 'P2' && n.pitchMidi === midi)!.id;
const withOverrides = (s: Score, overrides: Record<string, string>): Score => ({
  ...s,
  notes: s.notes.map((n) => (overrides[n.id] ? { ...n, stringOverride: overrides[n.id] } : n)),
});
const report = (s: Score, instrument: Instrument) => describeMissing({ score: s, timeline: buildTimeline(s, instrument) }, instrument);
const chosen = (s: Score, instrument: Instrument) => report(s, instrument)?.chosen.map((i) => [i.id, i.stringId]) ?? [];

describe('describeMissing: manual strings (N11)', () => {
  it('lists a manual string that differs from the bandura\'s own one, also where the pitch has a string', () => {
    const s = demo();
    const d4 = idOf(s, 62); // string 7 on «Моя бандура»
    const fSharp = idOf(s, 66); // no string
    const edited = withOverrides(s, { [d4]: 's5', [fSharp]: 's9' });
    const list = chosen(edited, mine);
    expect(list).toHaveLength(2);
    expect(list).toContainEqual([d4, 's5']);
    expect(list).toContainEqual([fSharp, 's9']);
    expect(report(edited, mine)?.items).toEqual([]);
  });

  it('a manual string equal to the bandura\'s own is not listed — until another bandura picks another string', () => {
    const s = demo();
    const d4 = idOf(s, 62);
    const edited = withOverrides(s, { [d4]: 's7' });
    expect(chosen(edited, mine)).toEqual([]);
    expect(swapped.mapPitch(62)?.id).toBe('s8');
    expect(chosen(edited, swapped)).toEqual([[d4, 's7']]);
  });
});
