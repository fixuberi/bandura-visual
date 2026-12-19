/**
 * What has been heard: the newest `capacity` samples of the stream, contiguous, so a frame or the refine history is a
 * `subarray` (no copy). Backed by 2 × capacity; when the back is full the newest `capacity` samples move to the front.
 * `end` = stream position (samples ever pushed) of the sample after the newest one.
 */
export class Ring {
  private readonly buf: Float32Array;
  private len = 0;
  private total = 0;

  constructor(readonly capacity: number) {
    this.buf = new Float32Array(2 * capacity);
  }

  /** Samples ever pushed. */
  get end(): number {
    return this.total;
  }

  /** Samples held (≤ capacity). */
  get size(): number {
    return Math.min(this.len, this.capacity);
  }

  push(x: ArrayLike<number>, from = 0, to = x.length): void {
    for (let i = from; i < to;) {
      if (this.len === this.buf.length) {
        this.buf.copyWithin(0, this.len - this.capacity, this.len);
        this.len = this.capacity;
      }
      const n = Math.min(to - i, this.buf.length - this.len);
      for (let k = 0; k < n; k++) this.buf[this.len + k] = x[i + k];
      this.len += n;
      this.total += n;
      i += n;
    }
  }

  /** The newest n samples (n ≤ size), oldest first. */
  tail(n: number): Float32Array {
    return this.buf.subarray(this.len - n, this.len);
  }

  /** The n samples that end at stream position `end` (must still be held). */
  at(end: number, n: number): Float32Array {
    const stop = this.len - (this.total - end);
    return this.buf.subarray(stop - n, stop);
  }

  /** Samples from stream position `from` (clamped to what is held) to the newest. */
  since(from: number): Float32Array {
    return this.tail(Math.max(0, Math.min(this.size, this.total - from)));
  }

  clear(): void {
    this.len = 0;
  }
}
