import type { ScanRow } from '../model/records';

/**
 * Which of the scans with the same pages a new composition joins: an active one before a trashed one (L7 restores a
 * trashed one), then the newest. After the open-time merge there is at most one per `pagesHash`; this is the tie-break.
 */
export function pickScan(sameHash: readonly ScanRow[]): ScanRow | undefined {
  return [...sameHash].sort((a, b) => Number(a.deletedAt !== null) - Number(b.deletedAt !== null) || b.createdAt - a.createdAt)[0];
}

/** A new composition under a scan whose active compositions already use `title` gets « (2)», « (3)», … */
export function siblingTitle(title: string, taken: readonly string[]): string {
  if (!taken.includes(title)) return title;
  for (let n = 2; ; n++) if (!taken.includes(`${title} (${n})`)) return `${title} (${n})`;
}
