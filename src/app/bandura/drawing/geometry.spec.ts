import { createInstrument, MY_BANDURA, type Line } from '../../../core/instrument';
import { drawStrings, VIEW_BOX } from './string-decor';

const myBandura = createInstrument(MY_BANDURA);

/** The preset geometry is the picture's contract: strings inside the drawing, never crossing, bass → treble. */
describe('my-bandura geometry', () => {
  const lines = myBandura.strings.map((s) => s.geometry);

  it('stays inside the viewBox', () => {
    for (const l of lines) {
      for (const [x, y] of [[l.x1, l.y1], [l.x2, l.y2]]) {
        expect(x).toBeGreaterThan(VIEW_BOX.x);
        expect(x).toBeLessThan(VIEW_BOX.x + VIEW_BOX.width);
        expect(y).toBeGreaterThan(VIEW_BOX.y);
        expect(y).toBeLessThan(VIEW_BOX.y + VIEW_BOX.height);
      }
    }
  });

  it('has no crossing strings', () => {
    const crossings: string[] = [];
    lines.forEach((a, i) => lines.slice(i + 1).forEach((b, j) => cross(a, b) && crossings.push(`${i + 1}×${i + j + 2}`)));
    expect(crossings).toEqual([]);
  });

  it('orders strings bass → treble left to right at the bridge', () => {
    const xs = lines.map((l) => l.x2);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });

  it('runs bunty down the neck from the nut; pegs of 6–21 descend the right shoulder', () => {
    const bunty = myBandura.strings.filter((s) => s.group === 'bunty');
    expect(new Set(bunty.map((s) => s.geometry.y1)).size).toBe(1);
    const pegs = myBandura.strings.filter((s) => s.group !== 'bunty').map((s) => s.geometry.y1);
    expect(pegs).toEqual([...pegs].sort((a, b) => a - b));
  });

  it('gives every string a label and a tail starting at its bridge end', () => {
    const drawn = drawStrings(myBandura.strings);
    expect(drawn.length).toBe(21);
    for (const d of drawn) expect([d.tail.x1, d.tail.y1]).toEqual([d.line.x2, d.line.y2]);
  });
});

function cross(a: Line, b: Line): boolean {
  const d = (a.x2 - a.x1) * (b.y2 - b.y1) - (a.y2 - a.y1) * (b.x2 - b.x1);
  if (!d) return false;
  const t = ((b.x1 - a.x1) * (b.y2 - b.y1) - (b.y1 - a.y1) * (b.x2 - b.x1)) / d;
  const u = ((b.x1 - a.x1) * (a.y2 - a.y1) - (b.y1 - a.y1) * (a.x2 - a.x1)) / d;
  return t > 0 && t < 1 && u > 0 && u < 1;
}
