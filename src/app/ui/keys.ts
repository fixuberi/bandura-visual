/**
 * Keyboard shortcuts of the app (the editor keys in the piano-roll, Space on «Композиція») share one rule:
 * a key is a shortcut only when nobody handled it yet, it is not typed into a field and no modal dialog is open.
 */
export function shortcutKey(e: KeyboardEvent): boolean {
  return !e.defaultPrevented && !typing(e.target) && !document.querySelector('dialog[open]');
}

/** Keys typed into a text field are not shortcuts (checkboxes, ranges and buttons are not text fields). */
export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(target.type);
}
