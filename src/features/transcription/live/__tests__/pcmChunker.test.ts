import { PcmChunker } from '../pcmChunker';

/** Recognisable bytes, so a slice can be checked against its absolute offset. */
function bytes(from: number, length: number): Uint8Array {
  const out = new Uint8Array(length);
  for (let i = 0; i < length; i++) out[i] = (from + i) % 251;
  return out;
}

function expectedSlice(from: number, length: number): number[] {
  return [...bytes(from, length)];
}

/** 2 bytes/ms → 10 ms window = 20 bytes, 8 ms hop = 16 bytes. */
function chunker() {
  return new PcmChunker({
    bytesPerMs: 2,
    windowMs: 10,
    hopMs: 8,
    minPartialMs: 2,
  });
}

describe('windowing', () => {
  it('emits nothing until a full window has arrived', () => {
    const c = chunker();
    c.append(bytes(0, 18));
    expect(c.take()).toEqual([]);
  });

  it('cuts a window at exactly the window size', () => {
    const c = chunker();
    c.append(bytes(0, 20));
    const [chunk] = c.take();
    expect(chunk.index).toBe(0);
    expect([...new Uint8Array(chunk.pcm)]).toEqual(expectedSlice(0, 20));
    expect(chunk.startMs).toBe(0);
    expect(chunk.endMs).toBe(10);
    expect(chunk.partial).toBe(false);
  });

  it('advances by the hop, so consecutive windows overlap', () => {
    const c = chunker();
    c.append(bytes(0, 36));
    const chunks = c.take();
    expect(chunks).toHaveLength(2);
    // Second window starts one hop in, not one window in — that overlap is
    // what stops a reference being cut in half at the boundary.
    expect([...new Uint8Array(chunks[1].pcm)]).toEqual(expectedSlice(16, 20));
    expect(chunks[1].startMs).toBe(8);
  });

  it('reports the overlap it was configured for', () => {
    expect(chunker().overlapMs).toBe(2);
  });

  it('reassembles a window that spans several appended buffers', () => {
    const c = chunker();
    // Capture delivers small buffers; a window is many of them.
    for (let i = 0; i < 10; i++) c.append(bytes(i * 3, 3));
    const [chunk] = c.take();
    expect([...new Uint8Array(chunk.pcm)]).toEqual(expectedSlice(0, 20));
  });

  it('numbers windows consecutively across calls', () => {
    const c = chunker();
    c.append(bytes(0, 20));
    c.take();
    c.append(bytes(20, 16));
    const [second] = c.take();
    expect(second.index).toBe(1);
  });
});

describe('retention', () => {
  it('releases audio no future window can reach', () => {
    const c = chunker();
    // An hour of capture is ~115 MB; holding the whole sermon to slice ten
    // seconds off the end is the leak the cache cap exists to prevent.
    for (let i = 0; i < 200; i++) {
      c.append(bytes(i * 16, 16));
      c.take();
    }
    const held = (c as unknown as { segments: Uint8Array[] }).segments;
    const heldBytes = held.reduce((n, s) => n + s.byteLength, 0);
    expect(heldBytes).toBeLessThanOrEqual(20 + 16);
  });

  it('still cuts correct content after discarding', () => {
    const c = chunker();
    for (let i = 0; i < 6; i++) c.append(bytes(i * 16, 16));
    const chunks = c.take();
    const last = chunks[chunks.length - 1];
    expect([...new Uint8Array(last.pcm)]).toEqual(
      expectedSlice(last.startMs * 2, 20)
    );
  });
});

describe('flush', () => {
  it('cuts the trailing audio at stop', () => {
    const c = chunker();
    c.append(bytes(0, 26));
    c.take();
    const tail = c.flush();
    expect(tail).not.toBeNull();
    expect(tail!.partial).toBe(true);
    expect([...new Uint8Array(tail!.pcm)]).toEqual(expectedSlice(16, 10));
  });

  it('drops a tail too short to be worth transcribing', () => {
    const c = chunker();
    c.append(bytes(0, 22));
    c.take();
    // 6 bytes = 3 ms left, above the 2 ms floor; 2 bytes would not be.
    const short = new PcmChunker({
      bytesPerMs: 2,
      windowMs: 10,
      hopMs: 8,
      minPartialMs: 10,
    });
    short.append(bytes(0, 22));
    short.take();
    expect(short.flush()).toBeNull();
  });

  it('does not re-emit already-cut audio', () => {
    const c = chunker();
    c.append(bytes(0, 20));
    c.take();
    c.flush();
    expect(c.flush()).toBeNull();
  });
});

describe('guards', () => {
  it('rejects a hop longer than the window', () => {
    expect(() => new PcmChunker({ windowMs: 1000, hopMs: 2000 })).toThrow();
  });

  it('ignores empty appends', () => {
    const c = chunker();
    c.append(new Uint8Array(0));
    expect(c.capturedMs).toBe(0);
  });

  it('keeps windows on sample boundaries with an odd byte rate', () => {
    // A window must never start or end mid-sample: Int16Array would throw.
    const c = new PcmChunker({ bytesPerMs: 3, windowMs: 3, hopMs: 3 });
    c.append(bytes(0, 40));
    for (const chunk of c.take()) {
      expect(chunk.pcm.byteLength % 2).toBe(0);
    }
  });
});
