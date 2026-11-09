/**
 * Exact rational time, measured in quarter notes.
 *
 * Plain data `{ n, d }` (not a class) so a Score survives JSON / IndexedDB / structured clone
 * without losing its prototype. Always normalised: d > 0, gcd(n, d) = 1.
 */
export interface Fraction {
  readonly n: number;
  readonly d: number;
}

function gcd(a: number, b: number): number {
  a = Math.abs(a);
  b = Math.abs(b);
  while (b) [a, b] = [b, a % b];
  return a || 1;
}

function of(n: number, d = 1): Fraction {
  if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0) {
    throw new Error(`Fraction: invalid ${n}/${d}`);
  }
  const g = gcd(n, d);
  const s = d < 0 ? -1 : 1;
  return { n: (s * n) / g || 0, d: (s * d) / g };
}

const ZERO = of(0);

const add = (a: Fraction, b: Fraction) => of(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Fraction, b: Fraction) => of(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Fraction, b: Fraction) => of(a.n * b.n, a.d * b.d);
const div = (a: Fraction, b: Fraction) => of(a.n * b.d, a.d * b.n);
const cmp = (a: Fraction, b: Fraction) => Math.sign(a.n * b.d - b.n * a.d);
const eq = (a: Fraction, b: Fraction) => a.n === b.n && a.d === b.d;
const max = (a: Fraction, b: Fraction) => (cmp(a, b) >= 0 ? a : b);
const min = (a: Fraction, b: Fraction) => (cmp(a, b) <= 0 ? a : b);
const toNumber = (a: Fraction) => a.n / a.d;
const toString = (a: Fraction) => (a.d === 1 ? `${a.n}` : `${a.n}/${a.d}`);
const lcm = (a: number, b: number) => (a / gcd(a, b)) * b;

/** Value-side companion of the `Fraction` type: `Fraction.add(a, b)`, `Fraction.of(1, 3)`, … */
export const Fraction = { of, ZERO, add, sub, mul, div, cmp, eq, max, min, toNumber, toString, lcm };
