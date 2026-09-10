import { applyHomophones, isCommonWordBook, repairVerseSeparator } from './asrHomophones';
import { formatReference, getBookById, resolveBookId } from './bookNames';
import type { ParsedReference } from './parseReference';

export type SpokenConfidence = 'high' | 'medium' | 'low';

export type SpokenReference = ParsedReference & {
  confidence: SpokenConfidence;
  source: 'spoken-citation';
  /** Set only for spoken lists like "verses 1, 3, and 5". */
  verses?: number[];
};

const ONES: Record<string, number> = {
  zero: 0,
  oh: 0,
  o: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
};

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const ORDINAL_BOOK: Record<string, string> = {
  first: '1',
  '1st': '1',
  second: '2',
  '2nd': '2',
  third: '3',
  '3rd': '3',
};

const SPOKEN_BOOK_ALIASES: Record<string, string> = {
  psalm: 'psalms',
  psalms: 'psalms',
  revelations: 'revelation',
  'song of solomon': 'song of solomon',
  'song of songs': 'song of solomon',
  'songs of solomon': 'song of solomon',
  'first corinthians': '1 corinthians',
  'second corinthians': '2 corinthians',
  'first thessalonians': '1 thessalonians',
  'second thessalonians': '2 thessalonians',
  'first timothy': '1 timothy',
  'second timothy': '2 timothy',
  'first peter': '1 peter',
  'second peter': '2 peter',
  'first john': '1 john',
  'second john': '2 john',
  'third john': '3 john',
  'first samuel': '1 samuel',
  'second samuel': '2 samuel',
  'first kings': '1 kings',
  'second kings': '2 kings',
  'first chronicles': '1 chronicles',
  'second chronicles': '2 chronicles',
};

/** Convert a number-word phrase (up to 176) into a digit string, or null. */
export function wordsToNumber(raw: string): number | null {
  const cleaned = raw
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/\band\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (/^\d+$/.test(cleaned)) return Number(cleaned);

  const tokens = cleaned.split(' ').filter(Boolean);
  let total = 0;
  let current = 0;
  let saw = false;

  for (const token of tokens) {
    if (token === 'hundred') {
      if (!saw) return null;
      current = (current || 1) * 100;
      continue;
    }
    if (ONES[token] != null) {
      current += ONES[token];
      saw = true;
      continue;
    }
    if (TENS[token] != null) {
      current += TENS[token];
      saw = true;
      continue;
    }
    return null;
  }

  total += current;
  if (!saw || total < 0 || total > 176) return null;
  return total;
}

function expandOrdinals(text: string): string {
  return text.replace(
    /\b(first|1st|second|2nd|third|3rd)\b(?=\s+(?:samuel|kings|chronicles|corinthians|thessalonians|timothy|peter|john)\b)/gi,
    (m) => ORDINAL_BOOK[m.toLowerCase()] ?? m
  );
}

/**
 * Replace number-word sequences with digits while preserving book names.
 * Runs greedily left-to-right on non-book regions after book matching windows.
 */
function digitizeNumbers(text: string): string {
  // Match multi-word numbers: "one hundred nineteen", "twenty eight", "sixteen"
  const pattern =
    /\b(?:(?:one|two|three|four|five|six|seven|eight|nine)\s+hundred(?:\s+and)?\s+)?(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/gi;

  return text.replace(pattern, (match) => {
    const n = wordsToNumber(match);
    return n != null ? String(n) : match;
  });
}

/**
 * `repaired` reports whether a verse separator had to be put back. The caller
 * uses it to cap confidence: a repaired citation reads exactly like a spoken
 * one by the time parsing sees it, and without the flag there is no way left
 * to tell "she said verse" from "we think she said verse".
 */
function normalizeSpokenWindow(input: string): { text: string; repaired: boolean } {
  let text = input.toLowerCase();
  text = text.replace(/[–—]/g, ' to ');
  // Commas survive: "verses 1, 3, and 5" is a list, and stripping them first
  // would flatten it into an unparseable run of digits. One comma is never a
  // list though — the pause between chapter and verse, "Revelation 7, verse 3
  // to 4", which otherwise costs the verse and leaves a bare chapter. Dropping
  // it only in front of "verse" leaves every list comma untouched, since those
  // fall *after* the word.
  text = text.replace(/(\d)\s*,\s*(?=verses?\b)/gi, '$1 ');
  text = text.replace(/[;:.]/g, ' ');
  text = text.replace(/\bthru\b/g, ' through');
  text = applyHomophones(text);
  text = expandOrdinals(text);
  for (const [alias, canon] of Object.entries(SPOKEN_BOOK_ALIASES)) {
    text = text.replace(new RegExp(`\\b${alias}\\b`, 'gi'), canon);
  }
  text = digitizeNumbers(text);
  // After digitizing, not before: the separator is only recognisable once both
  // sides are numerals, and "two this nineteen" has to become "2 this 19"
  // before there is anything to sit between.
  const beforeRepair = text;
  text = repairVerseSeparator(text);
  const repaired = text !== beforeRepair;
  text = text.replace(/\s+/g, ' ').trim();
  return { text, repaired };
}

type ParseHit = {
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  /**
   * Non-contiguous verses from a spoken list ("verses 1, 3, and 5").
   * Absent for plain single verses and ranges.
   */
  verses?: number[];
  confidence: SpokenConfidence;
  raw: string;
  index: number;
};

/**
 * A spoken list of verse numbers: "1, 3, and 5" / "16 and 17" / "2, 4".
 * Returns null unless at least two numbers are actually listed, so a single
 * verse keeps flowing through the simpler paths below.
 */
function matchVerseList(s: string): { verses: number[]; length: number } | null {
  const m = s.match(/^(\d+(?:\s*,\s*\d+)*(?:\s*,?\s*and\s+\d+)?)/);
  if (!m) return null;
  const verses = (m[1].match(/\d+/g) ?? []).map(Number);
  if (verses.length < 2) return null;
  // A list must be ascending; "3 and 1" is far more likely to be prose.
  for (let i = 1; i < verses.length; i++) {
    if (verses[i] <= verses[i - 1]) return null;
  }
  return { verses, length: m[0].length };
}

function tryParseAfterBook(
  after: string,
  bookId: number,
  raw: string,
  index: number
): ParseHit | null {
  const s = after.trim();

  // a. chapter N verse(s) M [through|to|- P]
  let m = s.match(
    /^chapter\s+(\d+)\s+(?:verses?|verse)\s+(\d+)\s*(?:through|to|-)\s*(\d+)/i
  );
  if (m) {
    return {
      bookId,
      chapter: Number(m[1]),
      verseStart: Number(m[2]),
      verseEnd: Number(m[3]),
      confidence: 'high',
      raw,
      index,
    };
  }

  // a2. chapter N verses LIST
  m = s.match(/^chapter\s+(\d+)\s+(?:verses?|verse)\s+/i);
  if (m) {
    const rest = s.slice(m[0].length);
    const list = matchVerseList(rest);
    if (list) {
      return {
        bookId,
        chapter: Number(m[1]),
        verseStart: list.verses[0],
        verses: list.verses,
        confidence: 'high',
        raw,
        index,
      };
    }
    const single = rest.match(/^(\d+)/);
    if (single) {
      return {
        bookId,
        chapter: Number(m[1]),
        verseStart: Number(single[1]),
        confidence: 'high',
        raw,
        index,
      };
    }
  }

  // chapter N only
  m = s.match(/^chapter\s+(\d+)(?!\s+\d)/i);
  if (m) {
    return {
      bookId,
      chapter: Number(m[1]),
      verseStart: 1,
      confidence: 'medium',
      raw,
      index,
    };
  }

  // b. bare N verse(s) … — no "chapter" keyword, e.g. "Psalm 119 verse 11"
  m = s.match(/^(\d+)\s+(?:verses?|verse)\s+/i);
  if (m) {
    const chapter = Number(m[1]);
    const rest = s.slice(m[0].length);
    const ranged = rest.match(/^(\d+)\s*(?:through|to|-)\s*(\d+)/i);
    if (ranged) {
      return {
        bookId,
        chapter,
        verseStart: Number(ranged[1]),
        verseEnd: Number(ranged[2]),
        confidence: 'high',
        raw,
        index,
      };
    }
    const list = matchVerseList(rest);
    if (list) {
      return {
        bookId,
        chapter,
        verseStart: list.verses[0],
        verses: list.verses,
        confidence: 'high',
        raw,
        index,
      };
    }
    const single = rest.match(/^(\d+)/);
    if (single) {
      return {
        bookId,
        chapter,
        verseStart: Number(single[1]),
        confidence: 'high',
        raw,
        index,
      };
    }
  }

  // c. bare N M [through|to P] — "John three sixteen to eighteen"
  m = s.match(/^(\d+)\s+(\d+)\s*(?:through|to|-)\s*(\d+)/);
  if (m) {
    return {
      bookId,
      chapter: Number(m[1]),
      verseStart: Number(m[2]),
      verseEnd: Number(m[3]),
      confidence: 'medium',
      raw,
      index,
    };
  }

  // c2. bare N M and P — "John three sixteen and seventeen"
  m = s.match(/^(\d+)\s+/);
  if (m) {
    const list = matchVerseList(s.slice(m[0].length));
    if (list) {
      return {
        bookId,
        chapter: Number(m[1]),
        verseStart: list.verses[0],
        verses: list.verses,
        confidence: 'medium',
        raw,
        index,
      };
    }
  }

  // c-bis. "four oh seven" — a spoken leading zero.
  //
  // "oh" digitizes to 0, so this arrives as "4 0 7" and the bare-N-M rule
  // below reads it as verse 0, which no book has: the citation then collapses
  // to a bare chapter. A standalone 0 between two numbers is always a spoken
  // leading zero, never a chapter or verse of its own.
  //
  // Except when the three run together as one number — "Psalm one oh one" is
  // chapter 101, not 1:01 — so the joined reading wins whenever the book is
  // actually long enough to have that chapter.
  m = s.match(/^(\d+)\s+0\s+(\d+)/);
  if (m) {
    const joined = Number(`${m[1]}0${m[2]}`);
    const meta = getBookById(bookId);
    if (meta && joined <= meta.chapterCount) {
      return { bookId, chapter: joined, verseStart: 1, confidence: 'low', raw, index };
    }
    return {
      bookId,
      chapter: Number(m[1]),
      verseStart: Number(m[2]),
      confidence: 'medium',
      raw,
      index,
    };
  }

  // d. bare N M
  m = s.match(/^(\d+)\s+(\d+)/);
  if (m) {
    return {
      bookId,
      chapter: Number(m[1]),
      verseStart: Number(m[2]),
      confidence: 'medium',
      raw,
      index,
    };
  }

  // c. bare N (whole chapter)
  m = s.match(/^(\d+)(?!\s+\d)/);
  if (m) {
    return {
      bookId,
      chapter: Number(m[1]),
      verseStart: 1,
      confidence: 'low',
      raw,
      index,
    };
  }

  return null;
}

const BOOK_SCAN =
  /\b((?:[123]\s+)?(?:song of solomon|song of songs|genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|ezra|nehemiah|esther|job|psalms|psalm|proverbs|ecclesiastes|isaiah|jeremiah|lamentations|ezekiel|daniel|hosea|joel|amos|obadiah|jonah|micah|nahum|habakkuk|zephaniah|haggai|zechariah|malachi|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|philemon|hebrews|james|peter|jude|revelation|revelations|gen|ex|exod|lev|num|deut|josh|judg|sam|kgs|chr|neh|esth|ps|prov|eccl|isa|jer|lam|ezek|dan|hos|obad|mic|nah|hab|zeph|hag|zech|mal|matt|mk|lk|jn|rom|cor|gal|eph|phil|col|thess|tim|tit|phlm|heb|jas|pet|rev))\b/gi;

/**
 * Parse a spoken-form scripture reference from a short transcript window.
 */
export function parseSpokenReference(input: string): SpokenReference | null {
  const { text: normalized, repaired } = normalizeSpokenWindow(input);
  if (!normalized) return null;

  BOOK_SCAN.lastIndex = 0;
  let match: RegExpExecArray | null;
  let best: ParseHit | null = null;

  while ((match = BOOK_SCAN.exec(normalized)) !== null) {
    const bookName = match[1].replace(/\s+/g, ' ').trim();
    const bookId = resolveBookId(bookName);
    if (!bookId) continue;

    const after = normalized.slice(match.index + match[0].length);
    const hit = tryParseAfterBook(after, bookId, match[0] + after.slice(0, 48), match.index);
    if (!hit) continue;
    if (!best || hit.index >= best.index) best = hit;
  }

  if (!best) return null;

  const bookMeta = getBookById(best.bookId);
  if (bookMeta && best.chapter > bookMeta.chapterCount) return null;

  // Books that are also ordinary words ("I have a job", "make your mark",
  // "acts of kindness") need corroboration. A bare chapter guess isn't enough
  // — require an explicit verse, or a "book of ___" cue in the window.
  if (bookMeta && isCommonWordBook(bookMeta.name)) {
    const cued = /\bbook of\b/i.test(normalized);
    const hasVerse = best.confidence === 'high' || best.confidence === 'medium';
    if (!cued && !hasVerse) return null;
  }

  const hasExplicitVerse =
    best.confidence === 'high' ||
    (best.confidence === 'medium' && /verse|\d+\s+\d+/.test(best.raw));
  const label = hasExplicitVerse
    ? formatReference(best.bookId, best.chapter, best.verseStart, best.verseEnd)
    : formatReference(best.bookId, best.chapter, 1).replace(/:1$/, '');

  // The verse itself is trusted enough to name in the label — the repair only
  // happens between two numbers, and the result still has to clear `bible.db`
  // bounds. What it is not is a citation the speaker demonstrably made, so it
  // stops at medium: offered as a chip, never written into the note unasked.
  // Promote to `high` only once a gate run shows the repair earning it.
  const confidence = repaired && best.confidence === 'high' ? 'medium' : best.confidence;

  return {
    bookId: best.bookId,
    chapter: best.chapter,
    verseStart: best.verseStart,
    verseEnd: best.verseEnd,
    verses: best.verses,
    raw: input.trim(),
    label,
    confidence,
    source: 'spoken-citation',
  };
}

/**
 * Scan a full transcript for spoken citations. Returns deduped candidates.
 */
export function extractSpokenReferences(transcript: string): SpokenReference[] {
  const text = transcript.replace(/\s+/g, ' ').trim();
  if (!text) return [];

  const windows: string[] = [];
  // Sentence-ish splits, then overlapping phrase windows
  const sentences = text.split(/(?<=[.!?])\s+|\n+/);
  for (const sentence of sentences) {
    if (sentence.trim().length >= 8) windows.push(sentence.trim());
  }
  // Also slide ~12-word windows for run-on speech
  const words = text.split(/\s+/);
  for (let i = 0; i < words.length; i += 6) {
    const slice = words.slice(i, i + 14).join(' ');
    if (slice.length >= 12) windows.push(slice);
  }

  const seen = new Set<string>();
  const out: SpokenReference[] = [];
  for (const window of windows) {
    const hit = parseSpokenReference(window);
    if (!hit) continue;
    const key = `${hit.bookId}:${hit.chapter}:${hit.verseStart}:${hit.verseEnd ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(hit);
  }
  return out;
}
