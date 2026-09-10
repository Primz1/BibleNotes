import type { SQLiteDatabase } from 'expo-sqlite';

import { getVerseByRef, searchVerses, type VerseRow } from '@/src/database/bible/queries';
import { formatReference } from '@/src/utils/bookNames';
import { tokenizeSearch } from '@/src/utils/searchQuery';
import {
  scanTranscript,
  scanTranscriptWithContext,
  type CarryOverContext,
  type RawCandidate,
} from './scanTranscript';

/**
 * Turn a finished transcript into references worth putting in a note.
 *
 * Runs once, after transcription, and its output is stored with the
 * attachment. Nothing re-parses at render time.
 *
 * Tiers decide what happens without asking:
 *   high   → inserted as a ribbon verse
 *   medium → offered as a chip the user confirms
 *   low    → discarded here and never shown
 */

export type ReferenceTier = 'high' | 'medium';

export type DetectedSource = 'spoken-citation' | 'carry-over' | 'quotation';

export type DetectedReference = {
  id: string;
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  label: string;
  preview: string;
  tier: ReferenceTier;
  source: DetectedSource;
  /** [start, end) into the transcript, for highlighting the preview. */
  charRange: [number, number];
};

/** Quotation recovery gates — deliberately strict; noise is worse than a miss. */
const QUOTE_MIN_WORDS = 8;
const QUOTE_MIN_LONG_WORDS = 5;
const QUOTE_ACCEPT_RATIO = 0.72;
/** A top hit this close to the runner-up isn't distinctive enough to trust. */
const QUOTE_UNIQUE_MARGIN = 0.12;
const QUOTE_CAP = 12;

/**
 * Phrases short and common enough that FTS will always find *a* verse, none of
 * which the speaker necessarily meant.
 */
const AMBIGUOUS_PHRASES = [
  'in the beginning',
  'the word of god',
  'i am the lord',
  'do not be afraid',
  'fear not',
  'the son of man',
  'the kingdom of god',
  'holy holy holy',
];

function refKey(bookId: number, chapter: number, verse: number, end?: number): string {
  return `${bookId}:${chapter}:${verse}:${end ?? ''}`;
}

function overlapRatio(a: string, b: string): number {
  const ta = new Set(tokenizeSearch(a));
  const tb = new Set(tokenizeSearch(b));
  if (!ta.size || !tb.size) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return hit / Math.min(ta.size, tb.size);
}

/**
 * Confirm a candidate names a verse that actually exists in this translation.
 *
 * Versification differs between translations, so a reference that is valid in
 * one can be out of bounds in another. Nothing reaches `high` without this.
 */
async function validate(
  db: SQLiteDatabase,
  c: RawCandidate,
  translation: string
): Promise<DetectedReference | null> {
  const verse = await getVerseByRef(db, c.bookId, c.chapter, c.verseStart, translation);
  if (!verse) return null;

  let preview = verse.text;
  if (c.verseEnd && c.verseEnd > c.verseStart) {
    const end = await getVerseByRef(db, c.bookId, c.chapter, c.verseEnd, translation);
    if (!end) return null;
    preview = `${verse.text} … ${end.text}`;
  }

  // Carry-over and fuzzy paths are inherently guesses; cap them at medium
  // however confident the local parse felt.
  const tier: ReferenceTier =
    c.confidence === 'high' && c.source === 'spoken-citation' ? 'high' : 'medium';

  return {
    id: `${c.source}-${refKey(c.bookId, c.chapter, c.verseStart, c.verseEnd)}`,
    bookId: c.bookId,
    chapter: c.chapter,
    verseStart: c.verseStart,
    verseEnd: c.verseEnd,
    label: c.label || formatReference(c.bookId, c.chapter, c.verseStart, c.verseEnd),
    preview,
    tier,
    source: c.source,
    charRange: c.charRange,
  };
}

/** True when a span is too generic to pin to one verse. */
export function isAmbiguousSpan(span: string): boolean {
  const norm = span.toLowerCase().replace(/\s+/g, ' ').trim();
  return AMBIGUOUS_PHRASES.some((p) => norm.includes(p));
}

/**
 * Recover references the speaker quoted without citing.
 *
 * Every gate here exists to suppress a specific kind of noise: short spans
 * match everything, stopword-heavy spans match nothing meaningful, and a top
 * hit that barely beats the runner-up ("in the beginning" → Genesis 1:1 or
 * John 1:1) is a coin flip, not a detection.
 */
async function findQuotations(
  db: SQLiteDatabase,
  transcript: string,
  translation: string,
  already: Set<string>
): Promise<DetectedReference[]> {
  const words = tokenizeSearch(transcript);
  if (words.length < QUOTE_MIN_WORDS) return [];

  const out: DetectedReference[] = [];
  const seen = new Set<string>(already);

  for (let i = 0; i + QUOTE_MIN_WORDS <= words.length && out.length < QUOTE_CAP; i += 4) {
    const spanWords = words.slice(i, i + 12);
    if (spanWords.length < QUOTE_MIN_WORDS) continue;
    // Stopword-heavy spans carry no distinctive signal.
    if (spanWords.filter((w) => w.length > 3).length < QUOTE_MIN_LONG_WORDS) continue;

    const span = spanWords.join(' ');
    if (isAmbiguousSpan(span)) continue;

    let hits: VerseRow[] = [];
    try {
      // Deliberately un-broadened: recovering a citation nobody spoke aloud
      // only works if the whole phrase is present. Any-word matches here would
      // attach confident-looking references to verses the preacher never read.
      hits = await searchVerses(db, span, translation, 3);
    } catch {
      continue;
    }
    const top = hits[0];
    if (!top) continue;

    const ratio = overlapRatio(span, top.text);
    if (ratio < QUOTE_ACCEPT_RATIO) continue;

    // Require the winner to be clearly ahead of the field.
    const runnerUp = hits[1];
    if (runnerUp && overlapRatio(span, runnerUp.text) > ratio - QUOTE_UNIQUE_MARGIN) continue;

    const key = refKey(top.book_id, top.chapter, top.verse);
    if (seen.has(key)) continue;
    seen.add(key);

    out.push({
      id: `quote-${key}`,
      bookId: top.book_id,
      chapter: top.chapter,
      verseStart: top.verse,
      label: formatReference(top.book_id, top.chapter, top.verse),
      preview: top.text,
      // Recovered quotations are never auto-inserted; the user confirms.
      tier: 'medium',
      source: 'quotation',
      charRange: [0, 0],
    });
  }

  return out;
}

export async function detectReferences(
  bibleDb: SQLiteDatabase,
  transcript: string,
  translation = 'WEB'
): Promise<DetectedReference[]> {
  const candidates = scanTranscript(transcript);
  const validated: DetectedReference[] = [];
  const seen = new Set<string>();

  for (const c of candidates) {
    const v = await validate(bibleDb, c, translation);
    if (!v) continue;
    const key = refKey(v.bookId, v.chapter, v.verseStart, v.verseEnd);
    if (seen.has(key)) continue;
    seen.add(key);
    validated.push(v);
  }

  const quotes = await findQuotations(bibleDb, transcript, translation, seen);
  return [...validated, ...quotes];
}

export type ChunkScanResult = {
  references: DetectedReference[];
  /** Thread into the next chunk so the walk continues across the boundary. */
  context: CarryOverContext | null;
};

/**
 * Per-chunk detection for live mode.
 *
 * Deliberately *not* `detectReferences`: that also runs `findQuotations`,
 * whose gates (eight-word minimum, twelve-word spans, a uniqueness margin
 * against the runner-up) were tuned against a whole sermon. A ten-second chunk
 * is roughly twenty-five words, so every span it could form is too short to be
 * distinctive — the precise noise those gates exist to suppress — and it would
 * cost up to twelve FTS queries per chunk, several hundred times a sermon.
 *
 * Quotation recovery still runs once, at stop, over the full transcript.
 */
export async function scanChunkReferences(
  bibleDb: SQLiteDatabase,
  text: string,
  translation = 'WEB',
  context: CarryOverContext | null = null
): Promise<ChunkScanResult> {
  const scan = scanTranscriptWithContext(text, context);
  const references: DetectedReference[] = [];
  const seen = new Set<string>();

  for (const c of scan.candidates) {
    const v = await validate(bibleDb, c, translation);
    if (!v) continue;
    const key = refKey(v.bookId, v.chapter, v.verseStart, v.verseEnd);
    if (seen.has(key)) continue;
    seen.add(key);
    references.push(v);
  }

  return { references, context: scan.context };
}
