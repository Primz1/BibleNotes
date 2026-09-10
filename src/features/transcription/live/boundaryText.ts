/**
 * Stitching one chunk's text onto the next.
 *
 * This is spec §4 "Problem A": a reference cut in half at a window boundary —
 * "turn to Romans" ends one chunk, "chapter five verse eight" begins the next.
 * Prepending the previous chunk's last few words gives the parser a whole
 * reference to find.
 *
 * It is *not* the carry-over fix. Carry-over is book/chapter state and is
 * threaded through `scanTranscriptWithContext`; no quantity of trailing words
 * substitutes for it, because the book was named minutes ago. Keeping the two
 * mechanisms in separate files is deliberate — conflating them is exactly the
 * mistake the first draft of the spec made.
 */

/** Enough to carry a book name and an ordinal ("second Timothy"). */
export const BOUNDARY_WORDS = 5;

export type StitchedChunk = {
  /** What to scan: carried words, then the chunk's own text. */
  text: string;
  /** Characters of carried prefix, for rebasing offsets. */
  prefixLength: number;
};

/** The last `count` whitespace-separated words, or '' if there are none. */
export function trailingWords(text: string, count = BOUNDARY_WORDS): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  return words.slice(Math.max(0, words.length - count)).join(' ');
}

/**
 * Prepend carried words to a chunk.
 *
 * A sentence terminator in the carried text would make `splitWithOffsets`
 * break before the chunk's own words and defeat the whole purpose, so
 * terminators are stripped from the prefix.
 */
export function stitchChunk(previousTail: string, chunkText: string): StitchedChunk {
  const carried = previousTail.replace(/[.!?]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!carried) return { text: chunkText, prefixLength: 0 };
  const prefix = `${carried} `;
  return { text: prefix + chunkText, prefixLength: prefix.length };
}

/**
 * Move a char range from stitched coordinates back onto the chunk's own text.
 *
 * Returns null when the match lies wholly inside the carried prefix: that
 * reference belonged to the previous chunk and was already reported there.
 * (The ledger would catch the repeat anyway, but dropping it here keeps the
 * per-chunk detection counts honest for Phase 0.)
 */
export function rebaseRange(
  range: readonly [number, number],
  prefixLength: number
): [number, number] | null {
  if (prefixLength === 0) return [range[0], range[1]];
  if (range[1] <= prefixLength) return null;
  return [Math.max(0, range[0] - prefixLength), range[1] - prefixLength];
}
