import { levelToBarHeight, peakLevel } from '../audioLevel';

/** Build an int16 PCM buffer from sample values. */
function pcm(...samples: number[]): ArrayBuffer {
  const arr = new Int16Array(samples);
  return arr.buffer;
}

describe('peakLevel', () => {
  it('reads silence as zero', () => {
    expect(peakLevel(pcm(0, 0, 0, 0))).toBe(0);
  });

  it('reads a full-scale sample as one', () => {
    expect(peakLevel(pcm(0, -32768, 0))).toBe(1);
  });

  it('takes the magnitude, so negative swings count', () => {
    expect(peakLevel(pcm(0, -16384, 0))).toBeCloseTo(0.5, 5);
  });

  it('reports the peak rather than the last sample', () => {
    expect(peakLevel(pcm(16384, 0, 0, 0))).toBeCloseTo(0.5, 5);
  });

  it('survives a buffer with a trailing odd byte', () => {
    // 5 bytes cannot form whole int16 samples; the last one must be ignored
    // rather than throwing the way `new Int16Array(buffer)` would.
    const bytes = new Uint8Array([0x00, 0x40, 0x00, 0x00, 0x7f]);
    expect(() => peakLevel(bytes.buffer)).not.toThrow();
    expect(peakLevel(bytes.buffer)).toBeCloseTo(0.5, 5);
  });

  it('returns zero for an empty buffer', () => {
    expect(peakLevel(new ArrayBuffer(0))).toBe(0);
    expect(peakLevel(new ArrayBuffer(1))).toBe(0);
  });

  it('still finds a loud sample when subsampling a long buffer', () => {
    const samples = new Int16Array(8192);
    // Land the peak on an index the stride actually visits.
    samples[0] = 32767;
    expect(peakLevel(samples.buffer, 512)).toBeGreaterThan(0.99);
  });
});

describe('levelToBarHeight', () => {
  it('maps silence to the minimum height', () => {
    expect(levelToBarHeight(0, 3, 34)).toBe(3);
  });

  it('maps full scale to the maximum height', () => {
    expect(levelToBarHeight(1, 3, 34)).toBe(34);
  });

  it('lifts quiet speech well clear of the floor', () => {
    // A linear mapping would put 0.1 at ~6px, which reads as a dead line.
    const quiet = levelToBarHeight(0.1, 3, 34);
    expect(quiet).toBeGreaterThan(12);
    expect(quiet).toBeLessThan(34);
  });

  it('stays within bounds for out-of-range input', () => {
    expect(levelToBarHeight(-1, 3, 34)).toBe(3);
    expect(levelToBarHeight(9, 3, 34)).toBe(34);
  });

  it('increases monotonically', () => {
    let prev = -Infinity;
    for (let l = 0; l <= 1.0001; l += 0.05) {
      const h = levelToBarHeight(l, 3, 34);
      expect(h).toBeGreaterThanOrEqual(prev);
      prev = h;
    }
  });
});
