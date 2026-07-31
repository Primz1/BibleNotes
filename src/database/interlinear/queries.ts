import type { SQLiteDatabase } from 'expo-sqlite';

export type Lexeme = {
  id: string;
  lemma: string | null;
  translit: string | null;
  pronunciation: string | null;
  pos: string | null;
  short_def: string | null;
  definition: string | null;
  derivation: string | null;
  language: string | null;
};

export type InterlinearToken = {
  id: string;
  book: string;
  book_id: number;
  chapter: number;
  verse: number;
  position: number;
  surface: string;
  translit: string | null;
  strongs: string | null;
  lemma: string | null;
  morph: string | null;
  gloss: string | null;
};

export type AlignmentSpan = {
  span: [number, number];
  token_ids: string[];
};

export type InterlinearVerse = {
  ref: string;
  book: string;
  book_id: number;
  chapter: number;
  verse: number;
  text: string;
  tokens: InterlinearToken[];
  alignment: AlignmentSpan[];
};

export async function getLexeme(
  db: SQLiteDatabase,
  strongs: string
): Promise<Lexeme | null> {
  return (
    (await db.getFirstAsync<Lexeme>(
      `SELECT * FROM lexemes WHERE id = ? COLLATE NOCASE`,
      [strongs.trim().toUpperCase()]
    )) ?? null
  );
}

export async function getInterlinearVerse(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number,
  verse: number
): Promise<InterlinearVerse | null> {
  const row = await db.getFirstAsync<{
    ref: string;
    book: string;
    book_id: number;
    chapter: number;
    verse: number;
    text: string;
    alignment_json: string;
  }>(
    `SELECT ref, book, book_id, chapter, verse, text, alignment_json
     FROM verses WHERE book_id = ? AND chapter = ? AND verse = ?`,
    [bookId, chapter, verse]
  );
  if (!row) return null;

  const tokens = await db.getAllAsync<InterlinearToken>(
    `SELECT id, book, book_id, chapter, verse, position, surface, translit, strongs, lemma, morph, gloss
     FROM tokens
     WHERE book_id = ? AND chapter = ? AND verse = ?
     ORDER BY position`,
    [bookId, chapter, verse]
  );

  let alignment: AlignmentSpan[] = [];
  try {
    alignment = JSON.parse(row.alignment_json) as AlignmentSpan[];
  } catch {
    alignment = [];
  }

  return {
    ref: row.ref,
    book: row.book,
    book_id: row.book_id,
    chapter: row.chapter,
    verse: row.verse,
    text: row.text,
    tokens,
    alignment,
  };
}

export async function getInterlinearChapter(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number
): Promise<InterlinearVerse[]> {
  const verseRows = await db.getAllAsync<{
    ref: string;
    book: string;
    book_id: number;
    chapter: number;
    verse: number;
    text: string;
    alignment_json: string;
  }>(
    `SELECT ref, book, book_id, chapter, verse, text, alignment_json
     FROM verses WHERE book_id = ? AND chapter = ?
     ORDER BY verse`,
    [bookId, chapter]
  );

  const allTokens = await db.getAllAsync<InterlinearToken>(
    `SELECT id, book, book_id, chapter, verse, position, surface, translit, strongs, lemma, morph, gloss
     FROM tokens
     WHERE book_id = ? AND chapter = ?
     ORDER BY verse, position`,
    [bookId, chapter]
  );

  const byVerse = new Map<number, InterlinearToken[]>();
  for (const t of allTokens) {
    const list = byVerse.get(t.verse) ?? [];
    list.push(t);
    byVerse.set(t.verse, list);
  }

  return verseRows.map((row) => {
    let alignment: AlignmentSpan[] = [];
    try {
      alignment = JSON.parse(row.alignment_json) as AlignmentSpan[];
    } catch {
      alignment = [];
    }
    return {
      ref: row.ref,
      book: row.book,
      book_id: row.book_id,
      chapter: row.chapter,
      verse: row.verse,
      text: row.text,
      tokens: byVerse.get(row.verse) ?? [],
      alignment,
    };
  });
}

export async function getWordOccurrences(
  db: SQLiteDatabase,
  strongs: string,
  limit = 60
): Promise<
  {
    tokenId: string;
    bookId: number;
    chapter: number;
    verse: number;
    surface: string;
    gloss: string | null;
    text: string;
  }[]
> {
  const id = strongs.trim().toUpperCase();
  return db.getAllAsync(
    `SELECT t.id AS tokenId, t.book_id AS bookId, t.chapter, t.verse,
            t.surface, t.gloss, v.text
     FROM tokens t
     JOIN verses v ON v.book_id = t.book_id AND v.chapter = t.chapter AND v.verse = t.verse
     WHERE t.strongs = ? COLLATE NOCASE
     ORDER BY t.book_id, t.chapter, t.verse, t.position
     LIMIT ?`,
    [id, limit]
  );
}

export async function countWordOccurrences(
  db: SQLiteDatabase,
  strongs: string
): Promise<number> {
  const row = await db.getFirstAsync<{ c: number }>(
    `SELECT COUNT(*) AS c FROM tokens WHERE strongs = ? COLLATE NOCASE`,
    [strongs.trim().toUpperCase()]
  );
  return row?.c ?? 0;
}
