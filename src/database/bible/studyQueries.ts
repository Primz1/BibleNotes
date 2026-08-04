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

export type StrongsCoverage = {
  otTagged: number;
  otTotal: number;
  ntTagged: number;
  ntTotal: number;
};

export type BridgeHit = {
  strongsNumber: string;
  lemma: string | null;
  transliteration: string | null;
  count: number;
};

export type StudyVerse = VerseRow & {
  matchedWord?: string | null;
};

let coverageCache: StrongsCoverage | null = null;

/** A0 — how complete BSB Strong's tagging is (honest UI copy). */
export async function getStrongsCoverage(db: SQLiteDatabase): Promise<StrongsCoverage> {
  if (coverageCache) return coverageCache;

  const row = await db.getFirstAsync<{
    otTagged: number;
    otTotal: number;
    ntTagged: number;
    ntTotal: number;
  }>(
    `SELECT
       (SELECT COUNT(DISTINCT v.id) FROM verses v
          JOIN verse_words vw ON vw.verse_id = v.id AND vw.strongs_number IS NOT NULL
        WHERE v.translation = 'BSB' AND v.book_id BETWEEN 1 AND 39) AS otTagged,
       (SELECT COUNT(*) FROM verses WHERE translation = 'BSB' AND book_id BETWEEN 1 AND 39) AS otTotal,
       (SELECT COUNT(DISTINCT v.id) FROM verses v
          JOIN verse_words vw ON vw.verse_id = v.id AND vw.strongs_number IS NOT NULL
        WHERE v.translation = 'BSB' AND v.book_id BETWEEN 40 AND 66) AS ntTagged,
       (SELECT COUNT(*) FROM verses WHERE translation = 'BSB' AND book_id BETWEEN 40 AND 66) AS ntTotal`
  );

  coverageCache = {
    otTagged: row?.otTagged ?? 0,
    otTotal: row?.otTotal ?? 0,
    ntTagged: row?.ntTagged ?? 0,
    ntTotal: row?.ntTotal ?? 0,
  };
  return coverageCache;
}

/** A1 — English word study via FTS (BSB). */
export async function searchEnglishStudy(
  db: SQLiteDatabase,
  query: string,
  limit = 400
): Promise<StudyVerse[]> {
  const q = normalizeSearchText(query);
  if (!q) return [];

  const run = async (match: string) =>
    db.getAllAsync<StudyVerse>(
      `SELECT v.*
       FROM verses_fts f
       JOIN verses v ON v.id = f.rowid
       WHERE f.text MATCH ? AND v.translation = ?
       ORDER BY v.book_id, v.chapter, v.verse
       LIMIT ?`,
      [match, STUDY_TRANSLATION, limit]
    );

  const andQ = buildFtsAndQuery(q);
  if (andQ) {
    const rows = await run(andQ);
    if (rows.length) return rows;
  }
  const orQ = buildFtsOrQuery(q);
  if (orQ) return run(orQ);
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
