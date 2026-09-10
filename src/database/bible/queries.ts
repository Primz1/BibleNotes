import type { SQLiteDatabase } from 'expo-sqlite';

import {
  buildFtsAndQuery,
  buildFtsOrQuery,
  normalizeSearchText,
  tokenizeSearch,
} from '@/src/utils/searchQuery';
import { sanitizeVerseWord } from '@/src/utils/sanitizeVerseWord';

export type VerseRow = {
  id: number;
  translation: string;
  book_id: number;
  chapter: number;
  verse: number;
  text: string;
};

export type StrongsEntry = {
  number: string;
  lemma: string | null;
  transliteration: string | null;
  definition: string | null;
  language: string | null;
};

export type VerseWord = {
  position: number;
  word: string;
  strongs_number: string | null;
};

/** One row of the Words browse list. Deliberately narrow: 14,197 of these load at once. */
export type StrongsBrowseEntry = {
  number: string;
  lemma: string | null;
  transliteration: string | null;
  /** First clause of the Strong's definition, enough to recognise the word by. */
  gloss: string | null;
  language: string | null;
  /** A-Z bucket, folded and stored at build time. '#' when nothing folds. */
  letter: string;
};

export type CrossRefRow = {
  to_book: number;
  to_chapter: number;
  to_verse_start: number;
  to_verse_end: number | null;
  votes: number;
};

export async function getVerses(
  db: SQLiteDatabase,
  opts: {
    translation?: string;
    bookId: number;
    chapter: number;
    verseStart?: number;
    verseEnd?: number;
  }
): Promise<VerseRow[]> {
  const translation = opts.translation ?? 'WEB';
  if (opts.verseStart != null) {
    const end = opts.verseEnd ?? opts.verseStart;
    return db.getAllAsync<VerseRow>(
      `SELECT * FROM verses
       WHERE translation = ? AND book_id = ? AND chapter = ?
         AND verse BETWEEN ? AND ?
       ORDER BY verse ASC`,
      [translation, opts.bookId, opts.chapter, opts.verseStart, end]
    );
  }
  return db.getAllAsync<VerseRow>(
    `SELECT * FROM verses
     WHERE translation = ? AND book_id = ? AND chapter = ?
     ORDER BY verse ASC`,
    [translation, opts.bookId, opts.chapter]
  );
}

/**
 * Highest verse number in a chapter, for building the verse picker grid.
 *
 * Keyed to the translation on purpose: versification differs between them for
 * a handful of passages (3 John, Psalm headings, Romans 16), so a grid built
 * from the wrong translation would offer verses that don't exist. Hits the
 * `idx_verses_lookup` index and reads no verse text.
 */
export async function getChapterVerseCount(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number,
  translation = 'WEB'
): Promise<number> {
  const row = await db.getFirstAsync<{ maxVerse: number | null }>(
    `SELECT MAX(verse) AS maxVerse FROM verses
     WHERE translation = ? AND book_id = ? AND chapter = ?`,
    [translation, bookId, chapter]
  );
  return row?.maxVerse ?? 0;
}

/**
 * Red-letter data for one chapter, as verse -> spans.
 *
 * One query per chapter load, matching how verses themselves are fetched —
 * never per verse. A `null` value means the whole verse is red; a verse absent
 * from the map has no words of Christ. Reads via the primary key prefix
 * (translation, book_id, chapter), so it is a range scan over a few rows.
 */
export async function getRedLetterForChapter(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number,
  translation: string
): Promise<Map<number, string | null>> {
  const rows = await db.getAllAsync<{ verse: number; spans: string | null }>(
    `SELECT verse, spans FROM red_letter_spans
     WHERE translation = ? AND book_id = ? AND chapter = ?`,
    [translation, bookId, chapter]
  );
  const out = new Map<number, string | null>();
  for (const row of rows) out.set(row.verse, row.spans);
  return out;
}

export async function getVerseByRef(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number,
  verse: number,
  translation = 'WEB'
): Promise<VerseRow | null> {
  return (
    (await db.getFirstAsync<VerseRow>(
      `SELECT * FROM verses WHERE translation = ? AND book_id = ? AND chapter = ? AND verse = ?`,
      [translation, bookId, chapter, verse]
    )) ?? null
  );
}

/**
 * How a result set was arrived at.
 *
 * `exact` — every word you typed appears in each verse.
 * `broadened` — nothing matched all your words, so this is verses containing
 *   *any* of them. Callers must say so; unlabelled broadened results read as
 *   the engine inventing matches.
 */
export type VerseSearchMode = 'exact' | 'broadened';

export type VerseSearchResult = { rows: VerseRow[]; mode: VerseSearchMode };

/** LIKE pattern matching a word *starting* with `token` — FTS `"token"*` by hand. */
function wordPrefixPattern(token: string): string {
  const escaped = token.replace(/([\\%_])/g, '\\$1');
  return `% ${escaped}%`;
}

/**
 * Word-prefix AND across tokens, without FTS.
 *
 * Needed because the wa-sqlite build expo-sqlite ships for web is compiled
 * without FTS5, so `verses_fts MATCH` throws there and the whole index is
 * unavailable. Matching on a leading space is what keeps this honest: the old
 * fallback used `text LIKE '%co%'`, which matched "se(co)nd", "(co)mmanded"
 * and "(co)mparable", so a search for "co heirs" returned Genesis 1 onward.
 *
 * Leading `%` means no index is usable either way, so this is a scan — fine as
 * a fallback, never the primary path.
 */
async function searchVersesByWordPrefix(
  db: SQLiteDatabase,
  tokens: string[],
  translation: string,
  limit: number,
  combine: 'AND' | 'OR'
): Promise<VerseRow[]> {
  const clause = tokens
    .map(() => `(' ' || lower(text)) LIKE ? ESCAPE '\\'`)
    .join(` ${combine} `);
  return db.getAllAsync<VerseRow>(
    `SELECT * FROM verses
     WHERE translation = ? AND (${clause})
     ORDER BY book_id, chapter, verse
     LIMIT ?`,
    [translation, ...tokens.map(wordPrefixPattern), limit]
  );
}

/**
 * Search verse text, reporting whether the hits actually matched everything
 * that was typed.
 *
 * Order of attack: FTS all-words → (if FTS is unavailable) LIKE all-words →
 * optionally broaden to any-word. A successful FTS query that returns nothing
 * is a real "no results" — broadening past it is opt-in, because silently
 * loosening the query is what makes search look like it is guessing.
 */
export async function searchVersesDetailed(
  db: SQLiteDatabase,
  query: string,
  translation = 'WEB',
  limit = 30,
  opts: { broaden?: boolean } = {}
): Promise<VerseSearchResult> {
  const q = normalizeSearchText(query);
  const tokens = tokenizeSearch(q);
  if (!q || !tokens.length) return { rows: [], mode: 'exact' };

  const runFts = async (match: string) =>
    db.getAllAsync<VerseRow>(
      `SELECT v.*
       FROM verses_fts
       JOIN verses v ON v.id = verses_fts.rowid
       WHERE verses_fts MATCH ? AND v.translation = ?
       ORDER BY rank
       LIMIT ?`,
      [match, translation, limit]
    );

  let ftsAvailable = true;
  const andQ = buildFtsAndQuery(q);
  if (andQ) {
    try {
      const hits = await runFts(andQ);
      if (hits.length) return { rows: hits, mode: 'exact' };
    } catch (e) {
      // Not "no matches" — the index itself is missing. Swallowing this
      // quietly is how a dead search engine came to look like bad ranking.
      ftsAvailable = false;
      if (__DEV__) {
        console.warn('[searchVerses] FTS unavailable, falling back to scan:', e);
      }
    }
  }

  if (!ftsAvailable) {
    const hits = await searchVersesByWordPrefix(db, tokens, translation, limit, 'AND');
    if (hits.length) return { rows: hits, mode: 'exact' };
  }

  if (!opts.broaden || tokens.length < 2) return { rows: [], mode: 'exact' };

  if (ftsAvailable) {
    const orQ = buildFtsOrQuery(q);
    if (orQ && orQ !== andQ) {
      try {
        const hits = await runFts(orQ);
        if (hits.length) return { rows: hits, mode: 'broadened' };
      } catch {
        // already reported above
      }
    }
    return { rows: [], mode: 'exact' };
  }

  const hits = await searchVersesByWordPrefix(db, tokens, translation, limit, 'OR');
  return hits.length ? { rows: hits, mode: 'broadened' } : { rows: [], mode: 'exact' };
}

/** Rows only. Precise by default — see `searchVersesDetailed` for broadening. */
export async function searchVerses(
  db: SQLiteDatabase,
  query: string,
  translation = 'WEB',
  limit = 30,
  opts: { broaden?: boolean } = {}
): Promise<VerseRow[]> {
  const { rows } = await searchVersesDetailed(db, query, translation, limit, opts);
  return rows;
}

export async function getStrongs(
  db: SQLiteDatabase,
  number: string
): Promise<StrongsEntry | null> {
  return (
    (await db.getFirstAsync<StrongsEntry>(
      `SELECT * FROM strongs WHERE number = ? COLLATE NOCASE`,
      [number]
    )) ?? null
  );
}

export async function searchStrongs(
  db: SQLiteDatabase,
  query: string,
  limit = 20
): Promise<StrongsEntry[]> {
  const q = query.trim();
  if (!q) return [];
  if (/^[HG]\d+$/i.test(q)) {
    const hit = await getStrongs(db, q.toUpperCase());
    return hit ? [hit] : [];
  }
  const like = `%${q}%`;
  return db.getAllAsync<StrongsEntry>(
    `SELECT * FROM strongs
     WHERE lemma LIKE ? OR transliteration LIKE ? OR definition LIKE ?
     LIMIT ?`,
    [like, like, like, limit]
  );
}

export async function getVerseWords(
  db: SQLiteDatabase,
  verseId: number
): Promise<VerseWord[]> {
  const rows = await db.getAllAsync<VerseWord>(
    `SELECT position, word, strongs_number FROM verse_words WHERE verse_id = ? ORDER BY position`,
    [verseId]
  );
  return rows.flatMap((row) => {
    const cleaned = sanitizeVerseWord(row);
    return cleaned ? [cleaned] : [];
  });
}

export async function getVerseWordsForIds(
  db: SQLiteDatabase,
  verseIds: number[]
): Promise<Map<number, VerseWord[]>> {
  const map = new Map<number, VerseWord[]>();
  if (!verseIds.length) return map;

  const placeholders = verseIds.map(() => '?').join(',');
  const rows = await db.getAllAsync<VerseWord & { verse_id: number }>(
    `SELECT verse_id, position, word, strongs_number
     FROM verse_words
     WHERE verse_id IN (${placeholders})
     ORDER BY verse_id, position`,
    verseIds
  );
  for (const row of rows) {
    const cleaned = sanitizeVerseWord({
      position: row.position,
      word: row.word,
      strongs_number: row.strongs_number,
    });
    if (!cleaned) continue;
    const list = map.get(row.verse_id) ?? [];
    list.push(cleaned);
    map.set(row.verse_id, list);
  }
  return map;
}

export type ConcordanceHit = {
  verseId: number;
  translation: string;
  bookId: number;
  chapter: number;
  verse: number;
  text: string;
  matchedWord: string;
};

/** Reverse concordance: Strong's number → verses that use it (BSB-tagged). */
export async function getConcordance(
  db: SQLiteDatabase,
  strongsNumber: string,
  opts?: { translation?: string; limit?: number }
): Promise<ConcordanceHit[]> {
  const number = strongsNumber.trim().toUpperCase();
  if (!number) return [];
  const limit = opts?.limit ?? 80;
  const translation = opts?.translation;

  if (translation) {
    return (
      await db.getAllAsync<{
        verseId: number;
        translation: string;
        bookId: number;
        chapter: number;
        verse: number;
        text: string;
        matchedWord: string;
      }>(
        `SELECT v.id AS verseId, v.translation, v.book_id AS bookId, v.chapter, v.verse,
                v.text, vw.word AS matchedWord
         FROM verse_words vw
         JOIN verses v ON v.id = vw.verse_id
         WHERE vw.strongs_number = ? COLLATE NOCASE AND v.translation = ?
         ORDER BY v.book_id, v.chapter, v.verse, vw.position
         LIMIT ?`,
        [number, translation, limit]
      )
    );
  }

  return db.getAllAsync<ConcordanceHit>(
    `SELECT v.id AS verseId, v.translation, v.book_id AS bookId, v.chapter, v.verse,
            v.text, vw.word AS matchedWord
     FROM verse_words vw
     JOIN verses v ON v.id = vw.verse_id
     WHERE vw.strongs_number = ? COLLATE NOCASE
     ORDER BY v.book_id, v.chapter, v.verse, vw.position
     LIMIT ?`,
    [number, limit]
  );
}

export async function countConcordance(
  db: SQLiteDatabase,
  strongsNumber: string,
  translation?: string
): Promise<number> {
  const number = strongsNumber.trim().toUpperCase();
  if (!number) return 0;
  if (translation) {
    const row = await db.getFirstAsync<{ c: number }>(
      `SELECT COUNT(*) AS c
       FROM verse_words vw
       JOIN verses v ON v.id = vw.verse_id
       WHERE vw.strongs_number = ? COLLATE NOCASE AND v.translation = ?`,
      [number, translation]
    );
    return row?.c ?? 0;
  }
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM verse_words WHERE strongs_number = ? COLLATE NOCASE`,
    [number]
  );
  return row?.c ?? 0;
}

export async function getCrossReferences(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number,
  verse: number
): Promise<CrossRefRow[]> {
  return db.getAllAsync<CrossRefRow>(
    `SELECT to_book, to_chapter, to_verse_start, to_verse_end, votes
     FROM cross_references
     WHERE from_book = ? AND from_chapter = ? AND from_verse = ?
     ORDER BY votes DESC`,
    [bookId, chapter, verse]
  );
}

/**
 * Every Strong's entry, for the alphabetical Words browse.
 *
 * One query of 14,197 narrow rows rather than paging: the table is small and
 * never changes at runtime. Rows arrive already ordered and already carrying
 * their A-Z bucket, both computed by the build -- the app used to sort them
 * itself, which meant roughly 200,000 Unicode normalisations on the JS thread
 * before the screen could paint.
 *
 * Only the leading clause of each definition is taken; the full text runs to
 * several hundred characters and the browse row shows one line.
 */
export async function listStrongsForBrowse(db: SQLiteDatabase): Promise<StrongsBrowseEntry[]> {
  return db.getAllAsync<StrongsBrowseEntry>(
    `SELECT number,
            lemma,
            transliteration,
            language,
            letter,
            TRIM(
              CASE
                WHEN INSTR(definition, ' — ') > 0
                  THEN SUBSTR(definition, 1, INSTR(definition, ' — ') - 1)
                ELSE definition
              END
            ) AS gloss
       FROM strongs
      ORDER BY sort_key, number`
  );
}
