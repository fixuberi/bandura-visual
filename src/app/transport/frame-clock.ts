import { DestroyRef, Injectable, inject } from '@angular/core';
import { TRANSPORT } from './transport.token';

export type FrameListener = (now: number) => void;

// jsdom (unit tests) may lack requestAnimationFrame.
const raf = (cb: () => void): unknown =>
  typeof requestAnimationFrame === 'function' ? requestAnimationFrame(cb) : setTimeout(cb, 16);
const cancelRaf = (handle: unknown): void =>
  typeof cancelAnimationFrame === 'function'
    ? cancelAnimationFrame(handle as number)
    : clearTimeout(handle as ReturnType<typeof setTimeout>);

/**
 * The single requestAnimationFrame loop of the app (O14). Each frame it reads `transport.now()` once and hands it
 * to every listener. Listeners mutate DOM / canvas directly — nothing here touches Angular change detection.
 * Runs only while someone listens.
 */
@Injectable({ providedIn: 'root' })
export class FrameClock {
  private readonly transport = inject(TRANSPORT);
  private readonly listeners = new Set<FrameListener>();
  private handle: unknown = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Calls `listener(now)` every frame; returns the unsubscribe function. */
  onFrame(listener: FrameListener): () => void {
    this.listeners.add(listener);
    if (this.handle === null) this.handle = raf(this.tick);
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) this.stop();
    };
  }

  private readonly tick = (): void => {
    this.handle = raf(this.tick);
    const now = this.transport.now();
    for (const listener of this.listeners) listener(now);
  };

  private stop(): void {
    if (this.handle !== null) cancelRaf(this.handle);
    this.handle = null;
  }
}
