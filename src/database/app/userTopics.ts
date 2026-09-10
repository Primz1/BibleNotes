import type { SQLiteDatabase } from 'expo-sqlite';

import { createId, now } from '@/src/utils/id';
import { titleCaseName } from '@/src/utils/displayCase';

/**
 * Topics the user curates by hand.
 *
 * Nave's topical index lives in `study.db`, a bundled read-only asset, so it
 * cannot grow. Anything the user builds lives here in `app.db` and is merged
 * into the same browser at read time — same list, same detail layout, so a
 * curated topic reads exactly like a shipped one.
 *
 * References are stored as passages (`book/chapter/verse`), never verse text,
 * so switching translation re-renders a topic without rewriting a single row.
 */

export type UserTopic = {
  id: string;
  name: string;
  slug: string;
  refCount: number;
  createdAt: number;
  updatedAt: number;
};

export type UserTopicRef = {
  id: string;
  topicId: string;
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  note: string;
  sortOrder: number;
};

type TopicRow = {
  id: string;
  name: string;
  slug: string;
  refCount: number;
  created_at: number;
  updated_at: number;
};

type RefRow = {
  id: string;
  topic_id: string;
  book_id: number;
  chapter: number;
  verse_start: number;
  verse_end: number | null;
  note: string;
  sort_order: number;
};

/**
 * Same normalization `study_topics.slug` was built with, so a single
 * lowercase-hyphenated prefix search spans both sources.
 */
export function topicSlug(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const TOPIC_SELECT = `
  SELECT t.id, t.name, t.slug, t.created_at, t.updated_at,
         (SELECT COUNT(*) FROM user_topic_refs r WHERE r.topic_id = t.id) AS refCount
  FROM user_topics t
`;

function toTopic(row: TopicRow): UserTopic {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    refCount: row.refCount,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toRef(row: RefRow): UserTopicRef {
  return {
    id: row.id,
    topicId: row.topic_id,
    bookId: row.book_id,
    chapter: row.chapter,
    verseStart: row.verse_start,
    verseEnd: row.verse_end,
    note: row.note,
    sortOrder: row.sort_order,
  };
}

export async function listUserTopics(db: SQLiteDatabase): Promise<UserTopic[]> {
  const rows = await db.getAllAsync<TopicRow>(`${TOPIC_SELECT} ORDER BY t.name`);
  return rows.map(toTopic);
}

export async function findUserTopicBySlug(
  db: SQLiteDatabase,
  slug: string
): Promise<UserTopic | null> {
  const row = await db.getFirstAsync<TopicRow>(`${TOPIC_SELECT} WHERE t.slug = ?`, [slug]);
  return row ? toTopic(row) : null;
}

export async function getUserTopic(
  db: SQLiteDatabase,
  id: string
): Promise<UserTopic | null> {
  const row = await db.getFirstAsync<TopicRow>(`${TOPIC_SELECT} WHERE t.id = ?`, [id]);
  return row ? toTopic(row) : null;
}

/**
 * Prefix-first search, mirroring `searchTopics` in the study layer so user and
 * Nave's topics rank consistently against the same typed text.
 */
export async function searchUserTopics(
  db: SQLiteDatabase,
  query: string,
  limit = 40
): Promise<UserTopic[]> {
  const q = topicSlug(query);
  if (!q) return [];
  const rows = await db.getAllAsync<TopicRow>(
    `${TOPIC_SELECT}
     WHERE t.slug LIKE ? OR t.slug LIKE ?
     ORDER BY (CASE WHEN t.slug LIKE ? THEN 0 ELSE 1 END), LENGTH(t.slug), t.name
     LIMIT ?`,
    [`${q}%`, `%-${q}%`, `${q}%`, limit]
  );
  return rows.map(toTopic);
}

/**
 * Create a topic, or return the existing one with the same slug.
 *
 * Idempotent on purpose: "add topic Sit" typed twice should land you on the
 * same topic, not create "Sit" and "sit" side by side.
 */
export async function createUserTopic(
  db: SQLiteDatabase,
  name: string
): Promise<UserTopic> {
  // Store it capitalised rather than fixing it up at render time: the name is
  // what gets exported, searched and shown, and a topic list mixing "FAITH"
  // with "sit" looks broken.
  const trimmed = titleCaseName(name);
  const slug = topicSlug(trimmed);
  if (!slug) throw new Error('A topic needs a name.');

  const existing = await findUserTopicBySlug(db, slug);
  if (existing) return existing;

  const id = createId();
  const ts = now();
  await db.runAsync(
    `INSERT INTO user_topics (id, name, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
    [id, trimmed, slug, ts, ts]
  );
  return { id, name: trimmed, slug, refCount: 0, createdAt: ts, updatedAt: ts };
}

export async function renameUserTopic(
  db: SQLiteDatabase,
  id: string,
  name: string
): Promise<void> {
  const trimmed = titleCaseName(name);
  const slug = topicSlug(trimmed);
  if (!slug) throw new Error('A topic needs a name.');

  const clash = await findUserTopicBySlug(db, slug);
  if (clash && clash.id !== id) {
    throw new Error(`You already have a topic called “${clash.name}”.`);
  }
  await db.runAsync(`UPDATE user_topics SET name = ?, slug = ?, updated_at = ? WHERE id = ?`, [
    trimmed,
    slug,
    now(),
    id,
  ]);
}

/** Refs go with it — `user_topic_refs.topic_id` cascades. */
export async function deleteUserTopic(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`DELETE FROM user_topics WHERE id = ?`, [id]);
}

export async function listUserTopicRefs(
  db: SQLiteDatabase,
  topicId: string
): Promise<UserTopicRef[]> {
  const rows = await db.getAllAsync<RefRow>(
    `SELECT * FROM user_topic_refs
     WHERE topic_id = ?
     ORDER BY sort_order, book_id, chapter, verse_start`,
    [topicId]
  );
  return rows.map(toRef);
}

/**
 * Add a passage. Adding the same one twice is a no-op, enforced by the unique
 * index rather than a read-then-write race.
 */
export async function addUserTopicRef(
  db: SQLiteDatabase,
  topicId: string,
  passage: {
    bookId: number;
    chapter: number;
    verseStart: number;
    verseEnd?: number | null;
    note?: string;
  }
): Promise<void> {
  const ts = now();
  const next = await db.getFirstAsync<{ next: number }>(
    `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM user_topic_refs WHERE topic_id = ?`,
    [topicId]
  );
  await db.runAsync(
    `INSERT OR IGNORE INTO user_topic_refs
       (id, topic_id, book_id, chapter, verse_start, verse_end, note, sort_order, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      createId(),
      topicId,
      passage.bookId,
      passage.chapter,
      passage.verseStart,
      passage.verseEnd ?? null,
      passage.note ?? '',
      next?.next ?? 0,
      ts,
    ]
  );
  await db.runAsync(`UPDATE user_topics SET updated_at = ? WHERE id = ?`, [ts, topicId]);
}

/**
 * Add several passages in one transaction — seeding a topic from a search.
 *
 * Deliberately not a loop over `addUserTopicRef`: that variant re-reads
 * `MAX(sort_order)` and re-stamps `updated_at` for every row, so seeding a
 * topic with sixty verses cost about a hundred and eighty statements. The
 * ordering base is read once and the timestamp written once.
 */
export async function addUserTopicRefs(
  db: SQLiteDatabase,
  topicId: string,
  passages: {
    bookId: number;
    chapter: number;
    verseStart: number;
    verseEnd?: number | null;
  }[]
): Promise<void> {
  if (!passages.length) return;
  const ts = now();
  const start = await db.getFirstAsync<{ next: number }>(
    `SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM user_topic_refs WHERE topic_id = ?`,
    [topicId]
  );
  let order = start?.next ?? 0;

  await db.withTransactionAsync(async () => {
    for (const p of passages) {
      await db.runAsync(
        `INSERT OR IGNORE INTO user_topic_refs
           (id, topic_id, book_id, chapter, verse_start, verse_end, note, sort_order, created_at)
         VALUES (?, ?, ?, ?, ?, ?, '', ?, ?)`,
        [
          createId(),
          topicId,
          p.bookId,
          p.chapter,
          p.verseStart,
          p.verseEnd ?? null,
          order++,
          ts,
        ]
      );
    }
    await db.runAsync(`UPDATE user_topics SET updated_at = ? WHERE id = ?`, [ts, topicId]);
  });
}

export async function removeUserTopicRef(db: SQLiteDatabase, refId: string): Promise<void> {
  await db.runAsync(`DELETE FROM user_topic_refs WHERE id = ?`, [refId]);
}

export async function setUserTopicRefNote(
  db: SQLiteDatabase,
  refId: string,
  note: string
): Promise<void> {
  await db.runAsync(`UPDATE user_topic_refs SET note = ? WHERE id = ?`, [note, refId]);
}
