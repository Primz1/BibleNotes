import type { SQLiteDatabase } from 'expo-sqlite';

import {
  buildFtsAndQuery,
  buildFtsOrQuery,
  normalizeSearchText,
} from '@/src/utils/searchQuery';
import type { StrongsEntry, VerseRow } from '@/src/database/bible/queries';
import { expandWordForms } from '@/src/features/study/stem';

/** Word study always uses BSB — that's where verse_words Strong's tags live. */
export const STUDY_TRANSLATION = 'BSB';

export type BridgeHit = {
  strongsNumber: string;
  lemma: string | null;
  transliteration: string | null;
  count: number;
};

export type StudyVerse = VerseRow & {
  matchedWord?: string | null;
};

/** A1 — English word study via FTS (BSB). */
/** Shorter than this, a prefix search returns most of Scripture. */
const MIN_ENGLISH_QUERY = 3;

export async function searchEnglishStudy(
  db: SQLiteDatabase,
  query: string,
  limit = 400
): Promise<StudyVerse[]> {
  const q = normalizeSearchText(query);
  if (!q) return [];
  // Below three characters a prefix match is meaningless -- "he" matches most
  // of the Bible. Strong's numbers never reach here; runStudy routes those
  // before this is called.
  if (q.replace(/[^a-z0-9]/gi, '').length < MIN_ENGLISH_QUERY) return [];

  // Relevance decides *which* verses; canonical order decides how they are
  // shown. Ordering the match itself by book put Genesis 1:1 at the top of
  // every broad query -- typing "hea" prefix-matched 3,022 verses and the
  // reader got "In the beginning" rather than anything about healing. Sorting
  // the ranked subset back into Bible order keeps the book grouping in the
  // list working, which a bare bm25 ordering would break.
  const run = async (match: string) =>
    db.getAllAsync<StudyVerse>(
      `SELECT * FROM (
         SELECT v.*
         FROM verses_fts f
         JOIN verses v ON v.id = f.rowid
         WHERE f.text MATCH ? AND v.translation = ?
         ORDER BY bm25(verses_fts)
         LIMIT ?
       )
       ORDER BY book_id, chapter, verse`,
      [match, STUDY_TRANSLATION, limit]
    );

  /**
   * Word-prefix scan for when FTS5 isn't there.
   *
   * The wa-sqlite build expo-sqlite ships for web is compiled without FTS5, so
   * `verses_fts MATCH` throws and word study died with "no such module: fts5"
   * rather than degrading. Matching on a leading space mirrors FTS prefix
   * semantics — "sit" finds "sitting", never "vi(sit)ed" mid-word.
   */
  const runScan = async (tokens: string[], combine: 'AND' | 'OR') => {
    const clause = tokens
      .map(() => `(' ' || lower(text)) LIKE ? ESCAPE '\\'`)
      .join(` ${combine} `);
    const patterns = tokens.map((t) => `% ${t.replace(/([\\%_])/g, '\\$1')}%`);
    return db.getAllAsync<StudyVerse>(
      `SELECT * FROM verses
       WHERE translation = ? AND (${clause})
       ORDER BY book_id, chapter, verse
       LIMIT ?`,
      [STUDY_TRANSLATION, ...patterns, limit]
    );
  };

  const tokens = q.split(/\s+/).filter(Boolean);

  const andQ = buildFtsAndQuery(q);
  if (andQ) {
    try {
      const rows = await run(andQ);
      if (rows.length) return rows;
    } catch {
      // Index unavailable, not "no matches" — scan instead of surfacing an error.
      return tokens.length ? runScan(tokens, 'AND') : [];
    }
  }
  const orQ = buildFtsOrQuery(q);
  if (orQ) {
    try {
      return await run(orQ);
    } catch {
      return tokens.length ? runScan(tokens, 'OR') : [];
    }
  }
  return [];
}

/** A2 — every distinct verse tagged with a Strong's number (BSB). */
export async function searchRootStudy(
  db: SQLiteDatabase,
  strongsNumber: string,
  limit = 800
): Promise<StudyVerse[]> {
  const number = strongsNumber.trim().toUpperCase();
  if (!number) return [];

  return db.getAllAsync<StudyVerse>(
    `SELECT v.id, v.translation, v.book_id, v.chapter, v.verse, v.text,
            MIN(vw.word) AS matchedWord
     FROM verse_words vw
     JOIN verses v ON v.id = vw.verse_id
     WHERE vw.strongs_number = ? COLLATE NOCASE AND v.translation = ?
     GROUP BY v.id
     ORDER BY v.book_id, v.chapter, v.verse
     LIMIT ?`,
    [number, STUDY_TRANSLATION, limit]
  );
}

export async function countRootStudy(
  db: SQLiteDatabase,
  strongsNumber: string
): Promise<number> {
  const number = strongsNumber.trim().toUpperCase();
  if (!number) return 0;
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(DISTINCT vw.verse_id) AS c
     FROM verse_words vw
     JOIN verses v ON v.id = vw.verse_id
     WHERE vw.strongs_number = ? COLLATE NOCASE AND v.translation = ?`,
    [number, STUDY_TRANSLATION]
  );
  return row?.c ?? 0;
}

/**
 * A3 — which original words underlie an English FTS match.
 * Approximates by matching verse_words.word against a small stem/inflection set.
 */
export async function getEnglishToStrongsBridge(
  db: SQLiteDatabase,
  query: string,
  verseIds: number[],
  limit = 24
): Promise<BridgeHit[]> {
  if (!verseIds.length) return [];
  const forms = expandWordForms(query);
  if (!forms.length) return [];

  const idPlaceholders = verseIds.map(() => '?').join(',');
  const formPlaceholders = forms.map(() => '?').join(',');

  return db.getAllAsync<BridgeHit>(
    `SELECT vw.strongs_number AS strongsNumber,
            s.lemma,
            s.transliteration,
            COUNT(DISTINCT vw.verse_id) AS count
     FROM verse_words vw
     JOIN strongs s ON s.number = vw.strongs_number COLLATE NOCASE
     WHERE vw.verse_id IN (${idPlaceholders})
       AND vw.strongs_number IS NOT NULL
       AND lower(vw.word) IN (${formPlaceholders})
     GROUP BY vw.strongs_number
     ORDER BY count DESC
     LIMIT ?`,
    [...verseIds, ...forms, limit]
  );
}

/** Resolve transliteration → Strong's entry (exact-ish, then LIKE). */
export async function resolveTransliteration(
  db: SQLiteDatabase,
  query: string
): Promise<StrongsEntry | null> {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return null;

  // Exact / diacritic-folded match only — avoid stealing English word studies via LIKE.
  return (
    (await db.getFirstAsync<StrongsEntry>(
      `SELECT * FROM strongs
       WHERE lower(transliteration) = ?
          OR lower(replace(replace(replace(transliteration, 'ē', 'e'), 'ō', 'o'), 'ā', 'a')) = ?
          OR lower(replace(replace(transliteration, 'ê', 'e'), 'ô', 'o')) = ?
       LIMIT 1`,
      [q, q, q]
    )) ?? null
  );
}
