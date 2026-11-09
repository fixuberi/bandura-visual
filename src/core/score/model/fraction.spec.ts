import { Fraction } from './fraction';

describe('Fraction', () => {
  const F = Fraction.of;

  it('normalises sign and gcd', () => {
    expect(F(2, 4)).toEqual({ n: 1, d: 2 });
    expect(F(3, -6)).toEqual({ n: -1, d: 2 });
    expect(F(0, 5)).toEqual({ n: 0, d: 1 });
  });

  it('does exact arithmetic', () => {
    expect(Fraction.add(F(1, 3), F(1, 6))).toEqual(F(1, 2));
    expect(Fraction.sub(F(1, 5), F(1, 4))).toEqual(F(-1, 20));
    expect(Fraction.mul(F(1, 2), F(4, 9))).toEqual(F(2, 9));
    expect(Fraction.div(F(1, 2), F(1, 3))).toEqual(F(3, 2));
    expect(Fraction.cmp(F(2, 3), F(3, 5))).toBe(1);
    expect(Fraction.toString(F(14, 5))).toBe('14/5');
  });

  it('rejects non-integers and zero denominators', () => {
    expect(() => F(1, 0)).toThrow();
    expect(() => F(0.5, 1)).toThrow();
  });
});
