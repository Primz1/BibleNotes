import type { SQLiteDatabase } from 'expo-sqlite';

import { getVerseByRef } from '@/src/database/bible/queries';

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
};

/** A topic in a list — name plus how much material sits behind it. */
export type TopicSummary = {
  id: number;
  name: string;
  slug: string;
  section: string;
  refCount: number;
};

const TOPIC_SUMMARY_SELECT = `
  SELECT t.id, t.name, t.slug, t.section, COUNT(r.id) AS refCount
  FROM study_topics t
  LEFT JOIN study_topic_refs r ON r.topic_id = t.id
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
     WHERE t.slug LIKE ? OR t.slug LIKE ?
     GROUP BY t.id
     HAVING refCount > 0
     ORDER BY (CASE WHEN t.slug LIKE ? THEN 0 ELSE 1 END), LENGTH(t.slug), t.name
     LIMIT ?`,
    [`${q}%`, `%-${q}%`, `${q}%`, limit]
  );
}

/**
 * Topics for the idle browse list, richest first.
 *
 * Nave's has 5,319 topics and most are one-line proper-noun stubs ("ABIEL — a
 * Benjamite"). Ordering by reference count puts the substantial studies —
 * FEAR, PRAYER, FAITH — at the top, which is what makes this a browsable
 * surface rather than a dictionary index.
 */
export async function listTopics(
  db: SQLiteDatabase,
  limit = 200
): Promise<TopicSummary[]> {
  return db.getAllAsync<TopicSummary>(
    `${TOPIC_SUMMARY_SELECT}
     GROUP BY t.id
     HAVING refCount > 0
     ORDER BY refCount DESC, t.name
     LIMIT ?`,
    [limit]
  );
}

/**
 * A topic's entries and resolved references, grouped by Nave's own facet
 * labels — the shape the spec's deliverable calls for. Returns null when the
 * topic name doesn't exist (case-sensitive: Nave's topic names are stored
 * exactly as printed, e.g. "FEAR", not "Fear").
 */
export async function getTopicRefs(
  studyDb: SQLiteDatabase,
  bibleDb: SQLiteDatabase,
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
  }>(`SELECT * FROM study_topic_refs WHERE topic_id = ? ORDER BY id`, [topic.id]);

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
      // A whole-chapter reference has no single verse to show text for —
      // showing the passage itself is a follow-on UI concern, not this query's.
      const verse =
        !row.is_whole_chapter && row.verse_start != null
          ? await getVerseByRef(bibleDb, row.book_id, row.chapter, row.verse_start, 'KJV')
          : null;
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
        text: verse?.text ?? null,
      });
    }
    entries.push({ id: entry.id, label: entry.label, sourceRef: entry.source_ref, refs });
  }

  return { id: topic.id, name: topic.name, section: topic.section, entries };
}
