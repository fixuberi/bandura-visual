import { Fraction } from '../../core/score';

/** Snap grid of the piano-roll editor, in quarters (♩ = 1); counted from the start of each system. */
export interface GridOption {
  id: string;
  label: string;
  step: Fraction;
}

export const GRIDS: readonly GridOption[] = [
  { id: '4', label: '1/4', step: Fraction.of(1) },
  { id: '8', label: '1/8', step: Fraction.of(1, 2) },
  { id: '16', label: '1/16', step: Fraction.of(1, 4) },
  { id: '8t', label: '1/8 тріоль', step: Fraction.of(1, 3) },
  { id: '16t', label: '1/16 тріоль', step: Fraction.of(1, 6) },
];

export const DEFAULT_GRID = GRIDS[1];
