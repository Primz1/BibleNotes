import { formatReference, resolveBookId } from './bookNames';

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
    .replace(/\s+/g, ' ')
    .trim();

  const patterns = [
    // Book + chapter:verse[-verse]
    /^((?:(?:[1-3]|I{1,3}|i{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+)?)\.?\s*(\d+)\s*:\s*(\d+)(?:\s*-\s*(\d+))?$/i,
    // Book + chapter verse (space instead of colon) — "John 3 16"
    /^((?:(?:[1-3]|I{1,3}|i{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+)?)\.?\s+(\d+)\s+(\d+)(?:\s*-\s*(\d+))?$/i,
    // Glued book+chapter:verse — "jn3:16" / "1cor13:4"
    /^((?:[1-3]|I{1,3}|i{1,3})?[A-Za-z][A-Za-z.]*)\.?\s*(\d+)\s*:\s*(\d+)(?:\s*-\s*(\d+))?$/i,
    // Book + chapter only — "Psalm 23" / "Ps23"
    /^((?:(?:[1-3]|I{1,3}|i{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+)?)\.?\s*(\d+)$/i,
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

/** Scan free text for the last scripture-like span (for inline detection). */
export function detectReferenceInText(text: string): ParsedReference | null {
  const pattern =
    /(?:(?:[1-3]|I{1,3})\s*)?[A-Za-z][A-Za-z.]*(?:\s+[A-Za-z]+)?\s*\d+(?:\s*[:\s]\s*\d+(?:\s*[-–—]\s*\d+)?)?/g;
  let last: ParsedReference | null = null;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const parsed = parseReference(m[0]);
    if (parsed) last = parsed;
  }
  return last;
}
