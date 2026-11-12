import type { Library } from '../../core/library';
import type { Score } from '../../core/score';

/** Quiet time after the last edit before it is written (D16: ~1 s). */
export const AUTOSAVE_DELAY_MS = 1000;

/**
 * Saving edits of a library entry (M3a). Every write goes through one queue, in order:
 *   first edit after opening → snapshot(id, 'before-edit') at once (the stored doc = the state before editing);
 *   each edit → the newest Score waits AUTOSAVE_DELAY_MS of quiet, then save(id, score);
 *   flush() → write the waiting Score now (before opening / restoring / a manual version, on page hide).
 * A pending Score of another entry is flushed before a new one waits. Errors go to `onError`, the queue goes on.
 */
export class Autosave {
  private pending: { id: string; score: Score } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly library: Pick<Library, 'save' | 'snapshot'>,
    private readonly onError: (what: string, e: unknown) => void,
    private readonly delayMs = AUTOSAVE_DELAY_MS,
  ) {}

  edited(id: string, score: Score, firstSinceOpen: boolean): void {
    if (this.pending && this.pending.id !== id) void this.flush();
    if (firstSinceOpen) this.run('зберегти версію перед правками', () => this.library.snapshot(id, 'before-edit'));
    this.pending = { id, score };
    this.stopTimer();
    this.timer = setTimeout(() => void this.flush(), this.delayMs);
  }

  /** Resolves when everything queued so far (including the pending Score) is written or has failed. */
  flush(): Promise<void> {
    this.stopTimer();
    const p = this.pending;
    this.pending = null;
    if (p) this.run('зберегти правки', () => this.library.save(p.id, p.score));
    return this.queue;
  }

  private run(what: string, work: () => Promise<unknown>): void {
    this.queue = this.queue.then(work).then(
      () => undefined,
      (e) => this.onError(what, e),
    );
  }

  private stopTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
