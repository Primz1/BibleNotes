/**
 * Amplitude readings for the live waveform.
 *
 * Kept separate from the recorder so it can be tested without a microphone,
 * and so the hot path (this runs on every PCM buffer) stays easy to inspect.
 */

/** Largest magnitude a signed 16-bit sample can reach. */
const INT16_PEAK = 32768;

/**
 * Peak amplitude of an int16 PCM buffer, as 0–1.
 *
 * Subsampled: a 16 kHz buffer can carry thousands of samples and we only need
 * enough to size one bar, so reading every sample would burn time on the JS
 * thread for no visible difference.
 */
export function peakLevel(pcm: ArrayBuffer, maxSamples = 512): number {
  // A trailing odd byte can't form a sample; Int16Array would throw on it.
  const usableBytes = pcm.byteLength - (pcm.byteLength % 2);
  if (usableBytes <= 0) return 0;

  const samples = new Int16Array(pcm, 0, usableBytes / 2);
  if (samples.length === 0) return 0;

  const stride = Math.max(1, Math.floor(samples.length / maxSamples));
  let peak = 0;
  for (let i = 0; i < samples.length; i += stride) {
    const v = Math.abs(samples[i]);
    if (v > peak) peak = v;
  }
  return Math.min(1, peak / INT16_PEAK);
}

/**
 * Map raw amplitude to bar height.
 *
 * Speech from across a room sits near the bottom of the linear range, so a
 * straight mapping gives a flat line that looks broken. The exponent lifts
 * quiet input into view while still leaving headroom for a shout.
 */
export function levelToBarHeight(level: number, minH: number, maxH: number): number {
  const shaped = Math.pow(Math.max(0, Math.min(1, level)), 0.45);
  return minH + (maxH - minH) * shaped;
}
