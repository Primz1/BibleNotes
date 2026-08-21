import type { SQLiteDatabase } from 'expo-sqlite';

import { BIBLE_SCHEMA } from '@/src/database/study/schema';


/**
 * Read path for the Nave's topical layer.
 *
 * study.db stores only references — book/chapter/verse pointers — never verse
 * text, so every read here is a two-step join done in application code: look
 * up the reference rows in study.db, then fetch the actual words from
 * bible.db's KJV rows. Nothing here writes to either database.
 */

export type TopicRef = {
  bookId: number;
  chapter: number;
  verseStart: number | null;
  verseEnd: number | null;
  isWholeChapter: boolean;
  inheritedBook: boolean;
  origin: string;
  confidence: number;
  sourceRef: string;
  /** KJV text for verseStart, when this isn't a whole-chapter reference. */
  text: string | null;
};

export type TopicEntry = {
  id: number;
  /** Nave's own facet label, e.g. "Lineage of" — null for unlabelled entries. */
  label: string | null;
  sourceRef: string;
  refs: TopicRef[];
};

export type TopicResult = {
  id: number;
  name: string;
  section: string;
  entries: TopicEntry[];
  /** Approved/edited study note, or null when this topic has none. */
  note: TopicNote | null;
  /** Original-language roots behind this topic. Empty when none qualified. */
  roots: TopicRoot[];
};

/**
 * One Hebrew or Greek root standing behind a topic's verses.
 *
 * `renderings` are the English words **BSB** uses for this root — Strong's
 * tagging exists only for BSB, while the topical layer renders KJV. The UI
 * must say so; presenting them as the KJV's wording would be false.
 */
export type TopicRoot = {
  strongsNumber: string;
  lemma: string | null;
  transliteration: string | null;
  language: string | null;
  definition: string | null;
  renderings: string[];
  verseCount: number;
  /** 'name' matched the topic name; 'concentration' is unusually dense here. */
  basis: string;
};

export type TopicNote = {
  summary: string;
  supportingRefs: string[];
  contested: boolean;
};

export type BookSetting = {
  bookId: number;
  author: string | null;
  setting: string | null;
  theme: string | null;
};

export type PassageVerse = {
  bookId: number;
  chapter: number;
  verse: number;
  text: string;
};

export type PassageWindow = {
  bookId: number;
  chapter: number;
  focusVerse: number;
  verses: PassageVerse[];
  spokenByJesus: boolean;
  book: BookSetting | null;
};

/** Clamp a ±radius window to a chapter's actual verse bounds. */
export function passageWindowBounds(verse: number, maxVerse: number, radius = 2): {
  start: number;
  end: number;
} {
  const focus = Math.max(1, verse);
  const cap = Math.max(1, maxVerse);
  return {
    start: Math.max(1, focus - radius),
    end: Math.min(cap, focus + radius),
  };
}

/** A topic in a list — name plus how much material sits behind it. */
export type TopicSummary = {
  id: number;
  name: string;
  slug: string;
  section: string;
  refCount: number;
};

const TOPIC_SUMMARY_SELECT = `
  SELECT t.id, t.name, t.slug, t.section, t.ref_count AS refCount
  FROM study_topics t
`;

/**
 * Topic search for the study search box.
 *
 * Matches on `slug`, not `name`: Nave's topic names are stored exactly as
 * printed — all caps, with punctuation like "ABSTINENCE, TOTAL" — so an exact
 * name match would fail for anyone typing normally. The slug column is
 * pre-normalized at build time (lowercase, hyphenated), which makes this a
 * plain indexed prefix search rather than a runtime normalization pass.
 *
 * Prefix matches rank above interior matches so typing "fear" surfaces FEAR
 * before "GODLY FEAR".
 */
export async function searchTopics(
  db: SQLiteDatabase,
  query: string,
  limit = 40
): Promise<TopicSummary[]> {
  const q = query.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!q) return [];
  return db.getAllAsync<TopicSummary>(
    `${TOPIC_SUMMARY_SELECT}
     WHERE t.ref_count > 0 AND (t.slug LIKE ? OR t.slug LIKE ?)
     ORDER BY (CASE WHEN t.slug LIKE ? THEN 0 ELSE 1 END), LENGTH(t.slug), t.name
     LIMIT ?`,
    [`${q}%`, `%-${q}%`, `${q}%`, limit]
  );
}

/**
 * Every topic that has at least one reference, in alphabetical order.
 *
 * Returns the full 5,319 rows rather than a page. That sounds heavy and isn't:
 * with `ref_count` denormalized onto the row there is no aggregate to compute,
 * the partial index on `name` supplies the ordering directly, and the payload
 * is five short columns — a few hundred KB that arrives once and then makes
 * A-Z jumping, sectioning and filtering pure in-memory work. Paging it would
 * cost a round trip every time the user flicked the list.
 */
export async function listTopics(db: SQLiteDatabase): Promise<TopicSummary[]> {
  return db.getAllAsync<TopicSummary>(
    `${TOPIC_SUMMARY_SELECT}
     WHERE t.ref_count > 0
     ORDER BY t.name`
  );
}

/**
 * Resolve a fixed set of topic names in one round trip.
 *
 * Used for the curated shortcut list at the top of the browser. Names are
 * matched exactly, and the result is returned in the order the caller asked
 * for rather than the order SQLite happens to return — the curation is the
 * point, so alphabetizing it here would undo it.
 */
export async function getTopicsByName(
  db: SQLiteDatabase,
  names: readonly string[]
): Promise<TopicSummary[]> {
  if (!names.length) return [];
  const placeholders = names.map(() => '?').join(',');
  const rows = await db.getAllAsync<TopicSummary>(
    `${TOPIC_SUMMARY_SELECT}
     WHERE t.ref_count > 0 AND t.name IN (${placeholders})`,
    [...names]
  );
  const byName = new Map(rows.map((r) => [r.name, r]));
  return names.map((n) => byName.get(n)).filter((r): r is TopicSummary => !!r);
}

/**
 * A topic's entries and resolved references, grouped by Nave's own facet
 * labels — the shape the spec's deliverable calls for. Returns null when the
 * topic name doesn't exist (case-sensitive: Nave's topic names are stored
 * exactly as printed, e.g. "FEAR", not "Fear").
 */
export async function getTopicRefs(
  studyDb: SQLiteDatabase,
  topicName: string
): Promise<TopicResult | null> {
  const topic = await studyDb.getFirstAsync<{ id: number; name: string; section: string }>(
    `SELECT id, name, section FROM study_topics WHERE name = ?`,
    [topicName]
  );
  if (!topic) return null;

  const entryRows = await studyDb.getAllAsync<{ id: number; label: string | null; source_ref: string }>(
    `SELECT id, label, source_ref FROM study_topic_entries WHERE topic_id = ? ORDER BY ordinal`,
    [topic.id]
  );

  // Verse text comes from the attached bible.db in this same statement. The
  // LEFT JOIN keeps unresolvable and whole-chapter references in the result
  // with a null text rather than dropping them — a reference Nave's printed
  // must always be shown, even when there is no single verse to quote.
  const refRows = await studyDb.getAllAsync<{
    entry_id: number;
    book_id: number;
    chapter: number;
    verse_start: number | null;
    verse_end: number | null;
    is_whole_chapter: number;
    inherited_book: number;
    origin: string;
    confidence: number;
    source_ref: string;
    text: string | null;
  }>(
    `SELECT r.entry_id, r.book_id, r.chapter, r.verse_start, r.verse_end,
            r.is_whole_chapter, r.inherited_book, r.origin, r.confidence,
            r.source_ref, v.text AS text
     FROM study_topic_refs r
     LEFT JOIN ${BIBLE_SCHEMA}.verses v
       ON v.translation = 'KJV'
      AND v.book_id = r.book_id
      AND v.chapter = r.chapter
      AND v.verse = r.verse_start
      AND r.is_whole_chapter = 0
     WHERE r.topic_id = ?
     ORDER BY r.id`,
    [topic.id]
  );

  const refsByEntry = new Map<number, typeof refRows>();
  for (const row of refRows) {
    const list = refsByEntry.get(row.entry_id) ?? [];
    list.push(row);
    refsByEntry.set(row.entry_id, list);
  }

  const entries: TopicEntry[] = [];
  for (const entry of entryRows) {
    const rows = refsByEntry.get(entry.id) ?? [];
    const refs: TopicRef[] = [];
    for (const row of rows) {
      refs.push({
        bookId: row.book_id,
        chapter: row.chapter,
        verseStart: row.verse_start,
        verseEnd: row.verse_end,
        isWholeChapter: !!row.is_whole_chapter,
        inheritedBook: !!row.inherited_book,
        origin: row.origin,
        confidence: row.confidence,
        sourceRef: row.source_ref,
        text: row.text,
      });
    }
    entries.push({ id: entry.id, label: entry.label, sourceRef: entry.source_ref, refs });
  }

  let note: TopicNote | null = null;
  try {
    note = await getTopicNote(studyDb, topic.id);
  } catch {
    // study-v1/v2 have no summaries table; v3 always does after build:study.
    note = null;
  }

  let roots: TopicRoot[] = [];
  try {
    roots = await getTopicRoots(studyDb, topic.id);
  } catch {
    // Older extracted databases predate study_topic_roots.
    roots = [];
  }

  return { id: topic.id, name: topic.name, section: topic.section, entries, note, roots };
}

/**
 * Roots for one topic, precomputed at build time (scripts/study/build-topic-roots.mjs).
 *
 * Precomputed rather than derived here because the derivation joins the 811k-row
 * `verse_words` table against a global frequency table — fine once on a
 * developer's machine, far too heavy to run on a phone when a topic opens.
 */
export async function getTopicRoots(
  db: SQLiteDatabase,
  topicId: number
): Promise<TopicRoot[]> {
  const rows = await db.getAllAsync<{
    strongs_number: string;
    lemma: string | null;
    transliteration: string | null;
    language: string | null;
    definition: string | null;
    renderings: string;
    verse_count: number;
    basis: string;
  }>(
    `SELECT strongs_number, lemma, transliteration, language, definition,
            renderings, verse_count, basis
     FROM study_topic_roots WHERE topic_id = ? ORDER BY ordinal`,
    [topicId]
  );

  return rows.map((r) => ({
    strongsNumber: r.strongs_number,
    lemma: r.lemma,
    transliteration: r.transliteration,
    language: r.language,
    definition: r.definition,
    renderings: safeParseRenderings(r.renderings),
    verseCount: r.verse_count,
    basis: r.basis,
  }));
}

/** Renderings are stored as JSON; a malformed row must not break the topic. */
function safeParseRenderings(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

async function getTopicNote(db: SQLiteDatabase, topicId: number): Promise<TopicNote | null> {
  const row = await db.getFirstAsync<{
    summary: string;
    supporting_refs: string;
    contested: number;
    review_status: string;
    edited_summary: string | null;
  }>(
    `SELECT summary, supporting_refs, contested, review_status, edited_summary
     FROM study_topic_summaries
     WHERE topic_id = ? AND facet_id IS NULL
       AND review_status IN ('approved', 'edited')
     LIMIT 1`,
    [topicId]
  );
  if (!row) return null;
  let supportingRefs: string[] = [];
  try {
    supportingRefs = JSON.parse(row.supporting_refs);
  } catch {
    supportingRefs = [];
  }
  return {
    summary: row.review_status === 'edited' && row.edited_summary?.trim()
      ? row.edited_summary.trim()
      : row.summary,
    supportingRefs,
    contested: !!row.contested,
  };
}

export async function getBookSetting(
  db: SQLiteDatabase,
  bookId: number
): Promise<BookSetting | null> {
  try {
    const row = await db.getFirstAsync<{
      book_id: number;
      author: string | null;
      setting: string | null;
      theme: string | null;
    }>(`SELECT book_id, author, setting, theme FROM book_meta WHERE book_id = ?`, [bookId]);
    if (!row) return null;
    return { bookId: row.book_id, author: row.author, setting: row.setting, theme: row.theme };
  } catch {
    return null;
  }
}

/**
 * Immediate neighbors of a cited verse, same chapter, from the attached bible.db.
 * Not stored in study.db — the window is cheap once the databases share a connection.
 */
export async function getPassageWindow(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number,
  verse: number,
  radius = 2
): Promise<PassageWindow | null> {
  const maxRow = await db.getFirstAsync<{ maxVerse: number | null }>(
    `SELECT MAX(verse) AS maxVerse FROM ${BIBLE_SCHEMA}.verses
     WHERE translation = 'KJV' AND book_id = ? AND chapter = ?`,
    [bookId, chapter]
  );
  const maxVerse = maxRow?.maxVerse;
  if (maxVerse == null) return null;

  const { start, end } = passageWindowBounds(verse, maxVerse, radius);
  const verses = await db.getAllAsync<PassageVerse>(
    `SELECT book_id AS bookId, chapter, verse, text FROM ${BIBLE_SCHEMA}.verses
     WHERE translation = 'KJV' AND book_id = ? AND chapter = ? AND verse BETWEEN ? AND ?
     ORDER BY verse`,
    [bookId, chapter, start, end]
  );
  if (!verses.length) return null;

  const red = await db.getFirstAsync<{ spans: string | null }>(
    `SELECT spans FROM ${BIBLE_SCHEMA}.red_letter_spans
     WHERE translation = 'KJV' AND book_id = ? AND chapter = ? AND verse = ?`,
    [bookId, chapter, verse]
  );

  return {
    bookId,
    chapter,
    focusVerse: verse,
    verses,
    spokenByJesus: red !== null && red !== undefined,
    book: await getBookSetting(db, bookId),
  };
}
