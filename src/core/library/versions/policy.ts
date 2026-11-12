/** D15: autosave writes a version at most once per this interval of edits. */
export const AUTO_VERSION_INTERVAL_MS = 5 * 60 * 1000;

/** Does a `save` at `now` also write a version? */
export function needsAutoVersion(lastVersionAt: number, now: number): boolean {
  return now - lastVersionAt >= AUTO_VERSION_INTERVAL_MS;
}
