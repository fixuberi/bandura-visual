import type { StringEvent } from '../../../core/timeline';
import { createHighlighter, MIN_NOW_S } from './string-highlights';

const ev = (stringId: string, tOn: number, tOff: number, extra: Partial<StringEvent> = {}): StringEvent => ({
  stringId,
  noteId: `${stringId}@${tOn}`,
  tOn,
  tOff,
  grace: false,
  ...extra,
});

describe('createHighlighter', () => {
  const events = [ev('s1', 0, 1), ev('s2', 0.5, 2, { hand: 'L' }), ev('s3', 1.2, 1.5, { hand: 'R' }), ev('s1', 1.8, 2.5), ev('s4', 9, 10)];
  const at = createHighlighter(events);

  it('marks sounding strings «now» and upcoming ones «next» with approach', () => {
    const h = at(0.6, 1.5);
    expect(h.get('s1')).toEqual({ phase: 'now', approach: 1 });
    expect(h.get('s2')).toEqual({ phase: 'now', hand: 'L', approach: 1 });
    expect(h.get('s3')?.phase).toBe('next');
    expect(h.get('s3')?.hand).toBe('R');
    expect(h.get('s3')?.approach).toBeCloseTo(1 - 0.6 / 1.5);
    expect(h.has('s4')).toBe(false);
  });

  it('lets «now» win over the same string\'s next pluck', () => {
    expect(at(0.9, 1.5).get('s1')?.phase).toBe('now');
    expect(at(1.1, 1.5).get('s1')?.phase).toBe('next');
  });

  it('scales the window: a shorter lookahead sees less', () => {
    expect(at(0.6, 0.5).has('s3')).toBe(false);
  });

  it('keeps very short plucks visible for MIN_NOW_S', () => {
    const grace = createHighlighter([ev('s5', 1, 1.01, { grace: true })]);
    expect(grace(1 + MIN_NOW_S / 2, 1).get('s5')?.phase).toBe('now');
    expect(grace(1 + MIN_NOW_S * 2, 1).has('s5')).toBe(false);
  });

  it('is empty before, after and without events', () => {
    expect(at(20, 1.5).size).toBe(0);
    expect(createHighlighter([])(0, 1.5).size).toBe(0);
  });
});
