import type { SQLiteDatabase } from 'expo-sqlite';

import { getVerseByRef, searchVerses, type VerseRow } from '@/src/database/bible/queries';
import { formatReference } from '@/src/utils/bookNames';
import {
  extractSpokenReferences,
  type SpokenConfidence,
  type SpokenReference,
} from '@/src/utils/parseSpokenReference';
import { tokenizeSearch } from '@/src/utils/searchQuery';

export type DetectedSource = 'spoken-citation' | 'quotation';

export type DetectedReference = {
  id: string;
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  label: string;
  preview: string;
  confidence: SpokenConfidence;
  source: DetectedSource;
};

function overlapRatio(a: string, b: string): number {
  const ta = new Set(tokenizeSearch(a));
  const tb = new Set(tokenizeSearch(b));
  if (!ta.size || !tb.size) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit++;
  return hit / Math.min(ta.size, tb.size);
}

function refKey(bookId: number, chapter: number, verse: number, end?: number): string {
  return `${bookId}:${chapter}:${verse}:${end ?? ''}`;
}

async function validateSpoken(
  bibleDb: SQLiteDatabase,
  hit: SpokenReference,
  translation: string
): Promise<DetectedReference | null> {
  const verse = await getVerseByRef(
    bibleDb,
    hit.bookId,
    hit.chapter,
    hit.verseStart,
    translation
  );
  if (!verse) return null;

  let preview = verse.text;
  if (hit.verseEnd && hit.verseEnd > hit.verseStart) {
    const end = await getVerseByRef(
      bibleDb,
      hit.bookId,
      hit.chapter,
      hit.verseEnd,
      translation
    );
    if (!end) return null;
    preview = `${verse.text} … ${end.text}`;
  }

  let confidence = hit.confidence;
  // Out-of-range already rejected; keep low if chapter-only guess
  if (hit.verseStart === 1 && !hit.verseEnd && hit.confidence === 'low') {
    confidence = 'low';
  }

  return {
    id: `spoken-${refKey(hit.bookId, hit.chapter, hit.verseStart, hit.verseEnd)}`,
    bookId: hit.bookId,
    chapter: hit.chapter,
    verseStart: hit.verseStart,
    verseEnd: hit.verseEnd,
    label: hit.label || formatReference(hit.bookId, hit.chapter, hit.verseStart, hit.verseEnd),
    preview,
    confidence,
    source: 'spoken-citation',
  };
}

async function findQuotations(
  bibleDb: SQLiteDatabase,
  transcript: string,
  translation: string,
  already: Set<string>,
  cap = 12
): Promise<DetectedReference[]> {
  const words = tokenizeSearch(transcript);
  if (words.length < 6) return [];

  const out: DetectedReference[] = [];
  const seen = new Set<string>(already);

  // Slide 8–12 word windows, step 4
  for (let i = 0; i + 8 <= words.length && out.length < cap; i += 4) {
    const len = Math.min(12, words.length - i);
    if (len < 6) continue;
    const spanWords = words.slice(i, i + len);
    const span = spanWords.join(' ');
    // Skip very short / stopword-heavy spans
    if (spanWords.filter((w) => w.length > 3).length < 4) continue;

    let hits: VerseRow[] = [];
    try {
      hits = await searchVerses(bibleDb, span, translation, 3);
    } catch {
      continue;
    }
    const top = hits[0];
    if (!top) continue;

    const ratio = overlapRatio(span, top.text);
    if (ratio < 0.6) continue;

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
      confidence: ratio >= 0.8 ? 'high' : 'medium',
      source: 'quotation',
    });
  }

  return out;
}

/**
 * Local scripture extraction: spoken citations + FTS quotation recovery.
 */
export async function extractScriptureFromTranscript(
  bibleDb: SQLiteDatabase,
  transcript: string,
  translation = 'WEB'
): Promise<DetectedReference[]> {
  const spoken = extractSpokenReferences(transcript);
  const validated: DetectedReference[] = [];
  const seen = new Set<string>();

  for (const hit of spoken) {
    const v = await validateSpoken(bibleDb, hit, translation);
    if (!v) continue;
    const key = refKey(v.bookId, v.chapter, v.verseStart, v.verseEnd);
    if (seen.has(key)) continue;
    seen.add(key);
    validated.push(v);
  }

  const quotes = await findQuotations(bibleDb, transcript, translation, seen);
  return [...validated, ...quotes];
}
