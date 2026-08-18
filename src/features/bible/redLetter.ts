/**
 * Runtime side of red-letter: turn a stored spans string into text segments.
 *
 * All the hard work — parsing markup, normalizing text, computing offsets —
 * happened at build time. This is a string split and nothing more, which is
 * what keeps it cheap enough to run while scrolling.
 */

/** What red-letter resolution a translation can offer. */
export type RedLetterMode = 'none' | 'verse' | 'span';

/** Whether the data came from the source's own markup or was derived. */
export type RedLetterOrigin = 'native' | 'derived';

export type VerseSegment = {
  text: string;
  red: boolean;
};

/**
 * Stored form for one verse:
 *   undefined — no row, so no words of Christ
 *   null      — the whole verse is red
 *   "a-b,c-d" — half-open character ranges into the verse text
 */
export type StoredSpans = string | null | undefined;

/** Parse "12-48,73-101" into ordered pairs, dropping anything malformed. */
export function parseSpans(spans: string): [number, number][] {
  const out: [number, number][] = [];
  for (const part of spans.split(',')) {
    const dash = part.indexOf('-');
    if (dash <= 0) continue;
    const start = Number(part.slice(0, dash));
    const end = Number(part.slice(dash + 1));
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (end <= start || start < 0) continue;
    out.push([start, end]);
  }
  return out;
}

/**
 * Split a verse into the fewest segments that express its red-letter markup.
 *
 * Returns a single segment for the two common cases — no red at all, and an
 * entirely red verse — so the renderer allocates nothing and mounts one text
 * node. Only genuinely partial verses produce a list, and 91% of those have
 * exactly one span, giving three segments at most.
 */
export function segmentVerse(text: string, spans: StoredSpans): VerseSegment[] {
  // No row for this verse: the overwhelmingly common case.
  if (spans === undefined) return [{ text, red: false }];
  // Whole verse red, stored as NULL precisely so this costs nothing.
  if (spans === null) return [{ text, red: true }];

  const ranges = parseSpans(spans);
  if (ranges.length === 0) return [{ text, red: false }];

  const segments: VerseSegment[] = [];
  let cursor = 0;

  for (const [start, end] of ranges) {
    // Clamp, and ignore ranges that start behind the cursor — overlapping
    // spans would otherwise duplicate text.
    const from = Math.max(cursor, Math.min(start, text.length));
    const to = Math.max(from, Math.min(end, text.length));
    if (to === from) continue;
    if (from > cursor) segments.push({ text: text.slice(cursor, from), red: false });
    segments.push({ text: text.slice(from, to), red: true });
    cursor = to;
  }

  if (cursor < text.length) segments.push({ text: text.slice(cursor), red: false });
  // A span covering everything collapses back to the single-node fast path.
  return segments.length ? segments : [{ text, red: false }];
}

/** True when this verse has any words of Christ to show. */
export function hasRedLetter(spans: StoredSpans): boolean {
  return spans !== undefined;
}
