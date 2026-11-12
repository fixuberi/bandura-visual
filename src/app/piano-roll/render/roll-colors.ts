/** Canvas cannot use CSS variables, so the roll reads the colour tokens (src/styles/colors.scss) once per resize. */
export interface RollColors {
  paper: string;
  ink: string;
  note: string;
  now: string;
  handLeft: string;
  handRight: string;
  missing: string;
  loop: string;
  voice: string;
}

export function readRollColors(el: Element): RollColors {
  const css = getComputedStyle(el);
  const token = (name: string) => css.getPropertyValue(name).trim() || 'gray';
  return {
    paper: token('--bv-paper'),
    ink: token('--bv-ink'),
    note: token('--bv-note'),
    now: token('--bv-now'),
    handLeft: token('--bv-hand-left'),
    handRight: token('--bv-hand-right'),
    missing: token('--bv-missing'),
    loop: token('--bv-loop'),
    voice: token('--bv-voice'),
  };
}
