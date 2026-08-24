import { formatReference, getBookById, resolveBookId } from './bookNames';

export type ParsedReference = {
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  raw: string;
  label: string;
};

/**
 * Parse a scripture reference string.
 * Accepts rushed forms: "jn 3:16", "John3:16", "1cor13:4-7", "rom 8 28", "Ps23".
 */
export function parseReference(input: string): ParsedReference | null {
  const raw = input.trim();
  if (!raw) return null;

  // Normalize rushed typing: collapse spaces around punctuation, allow missing colon.
  const normalized = raw
    .replace(/[–—]/g, '-')
    .replace(/[,;]/g, ' ')
    // "ps18v2", "john 3 v 16", "matt7vs24" — a `v` between two numbers is a
    // verse separator, never part of a book name (no book ends in v). This is
    // how references get typed live during a sermon.
    .replace(/(\d)\s*(?:vv|v|vss|vs|verses|verse|ver)\s*\.?\s*(\d)/gi, '$1:$2')
    .replace(/\s+/g, ' ')
    .trim();

  const patterns = [
    // Book + chapter:verse[-verse]
    /^((?:(?:[1-3]|I{1,3}|i{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+){0,2})\.?\s*(\d+)\s*:\s*(\d+)(?:\s*-\s*(\d+))?$/i,
    // Book + chapter verse (space instead of colon) — "John 3 16"
    /^((?:(?:[1-3]|I{1,3}|i{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+){0,2})\.?\s+(\d+)\s+(\d+)(?:\s*-\s*(\d+))?$/i,
    // Glued book+chapter:verse — "jn3:16" / "1cor13:4"
    /^((?:[1-3]|I{1,3}|i{1,3})?[A-Za-z][A-Za-z.]*)\.?\s*(\d+)\s*:\s*(\d+)(?:\s*-\s*(\d+))?$/i,
    // Book + chapter only — "Psalm 23" / "Ps23"
    /^((?:(?:[1-3]|I{1,3}|i{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+){0,2})\.?\s*(\d+)$/i,
  ];

  for (const pattern of patterns) {
    const match = normalized.match(pattern);
    if (!match) continue;

    const bookName = match[1].replace(/\./g, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    // Split glued ordinal: "1cor" → "1 cor"
    const spacedBook = bookName.replace(/^([1-3])([A-Za-z])/, '$1 $2');
    const bookId = resolveBookId(spacedBook) ?? resolveBookId(bookName);
    if (!bookId) continue;

    const chapter = Number(match[2]);
    const hasVerse = match[3] != null && match[3] !== '';
    const verseStart = hasVerse ? Number(match[3]) : 1;
    const verseEnd = match[4] ? Number(match[4]) : undefined;

    if (!chapter || chapter < 1 || !verseStart || verseStart < 1) continue;
    if (verseEnd != null && verseEnd < verseStart) continue;

    // Canonical chapter-count bounds check (static, translation-independent).
    // Verse-level bounds vary per chapter and require a bible.db lookup —
    // see src/database/bible/queries.ts::getVerseByRef, which callers that
    // need certainty (e.g. transcription scripture extraction) already use.
    const bookMeta = getBookById(bookId);
    if (bookMeta && chapter > bookMeta.chapterCount) continue;

    const label = hasVerse
      ? formatReference(bookId, chapter, verseStart, verseEnd)
      : `${formatReference(bookId, chapter, 1).replace(/:\s*1$/, '')}`;
    return {
      bookId,
      chapter,
      verseStart,
      verseEnd: hasVerse ? verseEnd : undefined,
      raw,
      label,
    };
  }

  return null;
}

/**
 * Scan free text for the last scripture-like span (for inline detection).
 *
 * Shares one scanner with `scanReferenceRanges` so detection and marking can
 * never disagree about what counts as a reference.
 */
export function detectReferenceInText(text: string): ParsedReference | null {
  const hits = scanReferenceRanges(text);
  return hits.length ? hits[hits.length - 1].ref : null;
}

/** A scripture reference found in free text, with its exact span. */
export type ReferenceHit = {
  /** Index of the first character of the reference in the source text. */
  start: number;
  /** Index one past the last character. */
  end: number;
  ref: ParsedReference;
};

/**
 * The scanning pattern shared by detection and span-finding.
 *
 * The trailing `(?![A-Za-z])` matters more than it looks. Without it, "you act
 * 1sam30:8" matches "act 1" first — "act" resolves to Acts, and the `1` that
 * belongs to `1sam` is swallowed — so the reference the user actually wrote is
 * never seen. Refusing to end a match on a digit that is glued to a letter
 * forces the scanner to give that `1` back and match `1sam30:8` whole.
 */
function referenceScanner(): RegExp {
  return /(?:(?:[1-3]|I{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+)?\s*\d+(?:\s*[:vV\s]\s*\d+(?:\s*[-–—]\s*\d+)?)?(?![A-Za-z])/g;
}

/**
 * Every scripture reference in `text`, with character offsets.
 *
 * Same candidate scan as `detectReferenceInText`, but it reports *where* each
 * reference sits so a span can be marked in place. The scanning regex is
 * greedy about book-name words and can swallow a preceding ordinary word
 * ("in John 3:16"), so each candidate is retried with leading words trimmed —
 * and the reported `start` moves with the trim.
 */
export function scanReferenceRanges(text: string): ReferenceHit[] {
  const pattern = referenceScanner();
  const hits: ReferenceHit[] = [];
  let m: RegExpExecArray | null;

  while ((m = pattern.exec(text)) !== null) {
    const whole = m[0];
    if (!whole.trim()) continue;

    // Offsets of each word inside `whole`, so trimming a leading word moves
    // `start` by the real amount even with irregular spacing.
    const wordStarts: number[] = [];
    const words = /\S+/g;
    let w: RegExpExecArray | null;
    while ((w = words.exec(whole)) !== null) wordStarts.push(w.index);

    for (const offset of wordStarts) {
      const candidate = whole.slice(offset);
      const ref = parseReference(candidate);
      if (!ref) continue;
      hits.push({
        start: m.index + offset,
        end: m.index + whole.length,
        ref,
      });
      break;
    }
  }

  return hits;
}

/**
 * The reference the caret is "on" — the one it sits inside, or failing that
 * the nearest one that ends at or before it.
 *
 * Pressing the verse button after typing `1sam30:8` should mark that
 * reference, so a reference ending exactly at the caret is the primary case.
 */
export function findReferenceNearCaret(text: string, caret: number): ReferenceHit | null {
  const hits = scanReferenceRanges(text);
  if (!hits.length) return null;

  const containing = hits.find((h) => caret >= h.start && caret <= h.end);
  if (containing) return containing;

  let best: ReferenceHit | null = null;
  for (const h of hits) {
    if (h.end <= caret && (!best || h.end > best.end)) best = h;
  }
  // Caret before every reference on the line (e.g. at the very start) — fall
  // back to the first, so the button still does something sensible.
  return best ?? hits[0];
}
