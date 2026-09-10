/**
 * Rolling window slicer over the live PCM stream.
 *
 * Deliberately pure: bytes go in, finished windows come out, and nothing here
 * knows about timers, whisper, or React. That is what makes the chunking
 * behaviour — the part Phase 0 is actually measuring — testable without a
 * device.
 *
 * Capture already delivers PCM to JS: `RecorderHost` receives int16 buffers in
 * `useAudioStream`'s `onBuffer` and hands them to `LiveWavWriter`. Live mode
 * adds a second consumer of that same callback, so there is no disk round-trip
 * and no re-reading the in-progress WAV. At 16 kHz mono int16 a ten-second
 * window is ~320 KB, and only about one window plus one hop is ever held.
 */

/** 16 kHz mono int16 — the capture format (`SERMON_STREAM`). */
export const DEFAULT_BYTES_PER_MS = 32;

export type PcmChunk = {
  /** 0-based position in the session, for ordering and logging. */
  index: number;
  /** Tightly packed int16 PCM, ready for `transcribeData`. */
  pcm: ArrayBuffer;
  /** Offsets from the start of capture, for end-to-end latency accounting. */
  startMs: number;
  endMs: number;
  /** True for the short final window emitted by `flush()`. */
  partial: boolean;
};

export type PcmChunkerOptions = {
  /** Window length. Phase 0 tunes this; 6s is the starting point. */
  windowMs?: number;
  /**
   * Distance between window starts. Less than `windowMs` gives the overlap
   * that stops a reference being cut in half at a boundary.
   */
  hopMs?: number;
  bytesPerMs?: number;
  /**
   * Below this, a final partial window is dropped rather than transcribed —
   * Whisper on a fragment of near-silence is a hallucination generator, and a
   * stray "Thank you." is worse than nothing.
   */
  minPartialMs?: number;
};

export class PcmChunker {
  private readonly windowBytes: number;
  private readonly hopBytes: number;
  private readonly minPartialBytes: number;
  private readonly bytesPerMs: number;

  /** Retained tail, oldest first. Compacted whenever a window is cut. */
  private segments: Uint8Array[] = [];
  /** Absolute byte offset of `segments[0][0]` from the start of capture. */
  private heldFrom = 0;
  /** Total bytes ever appended. */
  private total = 0;
  /** Absolute byte offset where the next window begins. */
  private nextStart = 0;
  private index = 0;

  constructor(opts: PcmChunkerOptions = {}) {
    const bytesPerMs = opts.bytesPerMs ?? DEFAULT_BYTES_PER_MS;
    // 6s/3s rather than the spec's opening 10s/8s. The hop *is* the latency
    // floor — nothing can be detected until the window carrying it closes — so
    // an 8s hop means a verse named at 0:01 surfaces at 0:09, which reads as
    // "it only worked when I stopped recording" on anything short of a sermon.
    // The cost is duty cycle, and there is room: tiny.en clears a 10s window in
    // ~1.8s on the A15, so ~1.1s per 3s hop is ~37% of a core against ~22%
    // before. Overlap also improves, 2s to 3s, so references are cut in half at
    // a boundary less often, not more. Still constructor parameters: the gate
    // run retunes these, it does not rewrite them.
    const windowMs = opts.windowMs ?? 6_000;
    const hopMs = opts.hopMs ?? 3_000;
    const minPartialMs = opts.minPartialMs ?? 1_500;

    if (bytesPerMs <= 0) throw new Error('bytesPerMs must be positive');
    if (windowMs <= 0) throw new Error('windowMs must be positive');
    if (hopMs <= 0 || hopMs > windowMs) {
      throw new Error('hopMs must be positive and no larger than windowMs');
    }

    this.bytesPerMs = bytesPerMs;
    // Even byte counts only: a window must not start or end mid-sample.
    this.windowBytes = evenBytes(windowMs * bytesPerMs);
    this.hopBytes = evenBytes(hopMs * bytesPerMs);
    this.minPartialBytes = evenBytes(minPartialMs * bytesPerMs);
  }

  /** Overlap between consecutive windows, in milliseconds. */
  get overlapMs(): number {
    return (this.windowBytes - this.hopBytes) / this.bytesPerMs;
  }

  /** Audio appended so far, in milliseconds. */
  get capturedMs(): number {
    return this.total / this.bytesPerMs;
  }

  /**
   * Add captured PCM. The caller must pass a copy it will not mutate —
   * native reuses its buffers, which is why `RecorderHost` already slices.
   */
  append(bytes: Uint8Array): void {
    if (bytes.byteLength === 0) return;
    this.segments.push(bytes);
    this.total += bytes.byteLength;
  }

  /** Cut every window that is now complete. Usually zero or one. */
  take(): PcmChunk[] {
    const out: PcmChunk[] = [];
    while (this.total >= this.nextStart + this.windowBytes) {
      out.push(this.cut(this.nextStart, this.windowBytes, false));
      this.nextStart += this.hopBytes;
      this.discardBefore(this.nextStart);
    }
    return out;
  }

  /**
   * Cut whatever remains at stop, so the last few seconds of a sermon are not
   * silently dropped. Returns null when too little is left to be worth it.
   */
  flush(): PcmChunk | null {
    const remaining = this.total - this.nextStart;
    if (remaining < this.minPartialBytes) return null;
    const chunk = this.cut(this.nextStart, remaining, true);
    this.nextStart = this.total;
    this.discardBefore(this.nextStart);
    return chunk;
  }

  /** Drop all retained audio. The session is over or being abandoned. */
  reset(): void {
    this.segments = [];
    this.heldFrom = 0;
    this.total = 0;
    this.nextStart = 0;
    this.index = 0;
  }

  private cut(from: number, length: number, partial: boolean): PcmChunk {
    const pcm = new Uint8Array(length);
    let written = 0;
    let cursor = this.heldFrom;

    for (const seg of this.segments) {
      const segStart = cursor;
      const segEnd = cursor + seg.byteLength;
      cursor = segEnd;
      if (segEnd <= from) continue;
      if (segStart >= from + length) break;

      const copyFrom = Math.max(0, from - segStart);
      const copyTo = Math.min(seg.byteLength, from + length - segStart);
      pcm.set(seg.subarray(copyFrom, copyTo), written);
      written += copyTo - copyFrom;
    }

    return {
      index: this.index++,
      pcm: pcm.buffer,
      startMs: from / this.bytesPerMs,
      endMs: (from + written) / this.bytesPerMs,
      partial,
    };
  }

  /**
   * Release audio no future window can reach. Without this the retained tail
   * grows to the whole sermon — 115 MB an hour, the exact leak the recording
   * cache cap exists to prevent.
   */
  private discardBefore(offset: number): void {
    let cursor = this.heldFrom;
    let drop = 0;
    for (const seg of this.segments) {
      if (cursor + seg.byteLength > offset) break;
      cursor += seg.byteLength;
      drop++;
    }
    if (drop === 0) return;
    this.segments = this.segments.slice(drop);
    this.heldFrom = cursor;
  }
}

function evenBytes(value: number): number {
  const n = Math.max(2, Math.floor(value));
  return n % 2 === 0 ? n : n - 1;
}
