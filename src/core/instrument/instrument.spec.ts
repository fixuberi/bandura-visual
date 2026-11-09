import { createInstrument, myBandura } from './index';

describe('instrument: my bandura preset', () => {
  it('has 21 strings in groups 5 + 2 + 14, ordered bass → treble', () => {
    expect(myBandura.strings.length).toBe(21);
    const count = (g: string) => myBandura.strings.filter((s) => s.group === g).length;
    expect([count('bunty'), count('pidbasky'), count('prystrunky')]).toEqual([5, 2, 14]);
    expect(myBandura.strings.map((s) => s.order)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  });

  it('uses range midpoints for strings 1 and 14', () => {
    expect(myBandura.strings[0].hz).toBe(59.5);
    expect(myBandura.strings[13].hz).toBe(490.5);
  });

  it('every string has a placeholder line', () => {
    for (const s of myBandura.strings) expect(Object.keys(s.geometry).sort()).toEqual(['x1', 'x2', 'y1', 'y2']);
  });
});

describe('mapPitch (written MIDI, exact)', () => {
  it('maps D2, A3, B♭4, D6', () => {
    expect(myBandura.mapPitch(38)?.order).toBe(1);
    expect(myBandura.mapPitch(57)?.order).toBe(6);
    expect(myBandura.mapPitch(70)?.name).toBe('сі♭');
    expect(myBandura.mapPitch(86)?.order).toBe(21);
  });

  it('returns null for chromatic and out-of-range notes', () => {
    expect(myBandura.mapPitch(66)).toBeNull(); // F#4
    expect(myBandura.mapPitch(71)).toBeNull(); // B4
    expect(myBandura.mapPitch(36)).toBeNull();
    expect(myBandura.mapPitch(88)).toBeNull();
  });
});

describe('mapFrequency (nearest within ±50 cents)', () => {
  it('maps measured Hz and near values', () => {
    expect(myBandura.mapFrequency(244)?.order).toBe(7);
    expect(myBandura.mapFrequency(244 * 2 ** (40 / 1200))?.order).toBe(7);
    expect(myBandura.mapFrequency(60)?.order).toBe(1);
  });

  it('returns null beyond 50 cents or for nonsense', () => {
    expect(myBandura.mapFrequency(244 * 2 ** (55 / 1200))).toBeNull();
    expect(myBandura.mapFrequency(20)).toBeNull();
    expect(myBandura.mapFrequency(0)).toBeNull();
  });

  it('works for any preset size', () => {
    const tiny = createInstrument({
      id: 't',
      name: 't',
      strings: [{ id: 'a', order: 1, group: 'bunty', name: 'ля', writtenMidi: 69, hz: 440, geometry: { x1: 0, y1: 0, x2: 0, y2: 1 } }],
    });
    expect(tiny.mapPitch(69)?.id).toBe('a');
    expect(tiny.mapFrequency(450)?.id).toBe('a');
  });
});
