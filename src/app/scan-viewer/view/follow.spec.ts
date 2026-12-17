import { followScroll, FollowPause, unionBox } from './follow';

const view = { top: 1000, left: 500, width: 800, height: 600 };

describe('followScroll', () => {
  it('тільки вертикаль: нота внизу - по горизонталі не рухає', () => {
    const r = followScroll({ x: 700, y: 1580, w: 20, h: 20 }, view);
    expect(r).toEqual({ top: Math.round(1590 - 200) });
  });

  it('тільки горизонталь: ліва межа на чверті ширини', () => {
    const r = followScroll({ x: 1400, y: 1200, w: 20, h: 20 }, view);
    expect(r).toEqual({ left: 1400 - 200 });
  });

  it('обидві осі', () => {
    const r = followScroll({ x: 1400, y: 1590, w: 20, h: 20 }, view);
    expect(r).toEqual({ top: 1400, left: 1200 });
  });

  it('всередині - null', () => {
    expect(followScroll({ x: 700, y: 1200, w: 20, h: 20 }, view)).toBeNull();
  });

  it('не менше 0', () => {
    const r = followScroll({ x: 10, y: 10, w: 20, h: 20 }, view);
    expect(r).toEqual({ top: 0, left: 0 });
  });

  it('бокс вищий за вікно: верх на полі', () => {
    const r = followScroll({ x: 700, y: 3000, w: 20, h: 700 }, view);
    expect(r).toEqual({ top: 3000 - 24 });
  });
});

describe('unionBox', () => {
  it('охоплює всі', () => {
    expect(unionBox([{ x: 10, y: 20, w: 5, h: 5 }, { x: 30, y: 10, w: 10, h: 10 }])).toEqual({ x: 10, y: 10, w: 30, h: 15 });
  });
});

describe('FollowPause', () => {
  it('пауза 3 с після дотику, потім ні', () => {
    const p = new FollowPause();
    expect(p.paused(0)).toBe(false);
    p.touch(10_000);
    expect(p.paused(12_999)).toBe(true);
    expect(p.paused(13_000)).toBe(false);
  });
});
