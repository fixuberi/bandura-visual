/** What a key press asks the editor to do. */
export type KeyAction =
  | 'undo'
  | 'redo'
  | 'delete'
  | 'hand-left'
  | 'hand-right'
  | 'hand-none'
  | 'grace'
  | 'clear-selection'
  | 'shift-earlier'
  | 'shift-later'
  | 'align';

export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
}

/**
 * Keys of the editor. Undo / redo work whenever there is something to undo (also after a manual string choice in
 * the «поза строєм» panel); the rest only in «Редагувати» mode, without modifiers (Ctrl+R etc. stay the browser's).
 *   Ctrl+Z undo · Ctrl+Shift+Z / Ctrl+Y redo · Delete / Backspace delete · L / R / 0 hand · G grace · Esc deselect
 *   [ / ] «зсунути далі» на крок сітки назад / вперед · A «вирівняти з іншим станом» (M3b)
 */
export function keyAction(e: KeyPress, editing: boolean): KeyAction | null {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const ctrl = e.ctrlKey || e.metaKey;
  if (ctrl && !e.altKey) {
    // Layout-independent too: on a Ukrainian layout Ctrl+Z gives «я», so the physical key decides.
    if (key === 'z' || key === 'я') return e.shiftKey ? 'redo' : 'undo';
    if ((key === 'y' || key === 'н') && !e.shiftKey) return 'redo';
    return null;
  }
  if (!editing || e.altKey) return null;
  switch (key) {
    case 'Delete':
    case 'Backspace':
      return 'delete';
    case 'Escape':
      return 'clear-selection';
  }
  if (e.shiftKey) return null;
  switch (key) {
    case 'l':
    case 'д':
      return 'hand-left';
    case 'r':
    case 'к':
      return 'hand-right';
    case '0':
      return 'hand-none';
    case 'g':
    case 'п':
      return 'grace';
    case '[':
    case 'х':
      return 'shift-earlier';
    case ']':
    case 'ї':
      return 'shift-later';
    case 'a':
    case 'ф':
      return 'align';
  }
  return null;
}
