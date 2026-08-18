/**
 * Bounded, memory-managed cache for full-chapter "context" reads.
 *
 * A note can hold many scripture ribbons; each one used to re-read (and retain)
 * the whole surrounding chapter on expand. This LRU dedupes those reads and caps
 * how many chapters stay resident, and it registers with the memory manager so
 * it is trimmed on OS memory pressure. Behaviour is unchanged — it only avoids
 * redundant SQLite reads and unbounded retention.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { getVerses, type VerseRow } from '@/src/database/bible/queries';
import { LruCache } from '@/src/lib/memory/lru';
import { registerManagedCache } from '@/src/lib/memory/memoryManager';

const CHAPTER_CACHE_MAX = 12;

const cache = new LruCache<string, VerseRow[]>({ maxEntries: CHAPTER_CACHE_MAX });
registerManagedCache(cache);

function key(translation: string, bookId: number, chapter: number): string {
  return `${translation}:${bookId}:${chapter}`;
}

/** Full-chapter verses for a passage's surrounding context, memoized (LRU). */
export async function getChapterContext(
  db: SQLiteDatabase,
  translation: string,
  bookId: number,
  chapter: number,
): Promise<VerseRow[]> {
  const cacheKey = key(translation, bookId, chapter);
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const rows = await getVerses(db, { translation, bookId, chapter });
  cache.set(cacheKey, rows);
  return rows;
}

/** Exposed for diagnostics/tests. */
export const __verseContextCache = cache;
