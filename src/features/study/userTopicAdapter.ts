import { getAppDb } from '@/src/database';
import { getBibleDb } from '@/src/database/bible';
import { getVerses } from '@/src/database/bible/queries';
import {
  listUserTopicRefs,
  type UserTopic,
  type UserTopicRef,
} from '@/src/database/app/userTopics';
import type { TopicResult, TopicSummary } from '@/src/database/study/queries';

/**
 * Presents a curated topic in the exact shape Nave's topics arrive in.
 *
 * The point is that `TopicBrowser` needs no second rendering path: a topic the
 * user built opens into the same list, with the same verse rows and the same
 * basket behaviour, because it is handed the same `TopicResult`.
 *
 * Nave's ids are numeric row ids from `study.db`; curated topics are TEXT ids
 * in `app.db`. Rather than widen the shared type, curated topics carry a
 * sentinel numeric id and are tracked by their real string id alongside.
 */
export const USER_TOPIC_ID = -1;

/** Section label curated topics group under in the browser. */
export const USER_TOPIC_SECTION = 'Yours';

export function userTopicToSummary(topic: UserTopic): TopicSummary {
  return {
    id: USER_TOPIC_ID,
    name: topic.name,
    slug: topic.slug,
    section: USER_TOPIC_SECTION,
    refCount: topic.refCount,
  };
}

export function isUserTopicSummary(summary: TopicSummary): boolean {
  return summary.id === USER_TOPIC_ID;
}

/**
 * Fetch the text for every reference in one query.
 *
 * The obvious version — `Promise.all(refs.map(getVerses))` — issues one query
 * per reference. A topic seeded from a search carries dozens, so opening it
 * fired dozens of concurrent reads at a 124 MB database; on a phone already
 * low on memory that is enough to take the app down. One statement instead,
 * with the rows redistributed in memory afterwards.
 */
async function loadRefTexts(
  refs: UserTopicRef[],
  translation: string
): Promise<(string | null)[]> {
  if (!refs.length) return [];
  try {
    const bible = await getBibleDb();
    const clauses = refs
      .map(() => '(book_id = ? AND chapter = ? AND verse BETWEEN ? AND ?)')
      .join(' OR ');
    const params: (string | number)[] = [translation];
    for (const r of refs) {
      params.push(r.bookId, r.chapter, r.verseStart, r.verseEnd ?? r.verseStart);
    }

    const rows = await bible.getAllAsync<{
      book_id: number;
      chapter: number;
      verse: number;
      text: string;
    }>(
      `SELECT book_id, chapter, verse, text
       FROM verses
       WHERE translation = ? AND (${clauses})
       ORDER BY book_id, chapter, verse`,
      params
    );

    const byKey = new Map<string, string>();
    for (const row of rows) {
      byKey.set(`${row.book_id}:${row.chapter}:${row.verse}`, row.text);
    }

    return refs.map((r) => {
      const parts: string[] = [];
      for (let v = r.verseStart; v <= (r.verseEnd ?? r.verseStart); v++) {
        const hit = byKey.get(`${r.bookId}:${r.chapter}:${v}`);
        if (hit) parts.push(hit);
      }
      return parts.join(' ') || null;
    });
  } catch {
    // Text is a nicety — the references themselves still render without it.
    return refs.map(() => null);
  }
}

/**
 * Build the openable topic for a curated collection.
 *
 * Verse text comes from `bible.db` in the reader's current translation —
 * unlike Nave's rows, which carry KJV text baked in at build time. A curated
 * topic stores passages only, so it follows the translation the user reads in.
 */
export async function loadUserTopic(
  topic: UserTopic,
  translation: string
): Promise<{ result: TopicResult; refs: UserTopicRef[] }> {
  const appDb = await getAppDb();
  const refs = await listUserTopicRefs(appDb, topic.id);

  const texts = await loadRefTexts(refs, translation);

  return {
    refs,
    result: {
      id: USER_TOPIC_ID,
      name: topic.name,
      section: USER_TOPIC_SECTION,
      note: null,
      roots: [],
      entries: [
        {
          id: 0,
          label: null,
          sourceRef: '',
          refs: refs.map((r, i) => ({
            bookId: r.bookId,
            chapter: r.chapter,
            verseStart: r.verseStart,
            verseEnd: r.verseEnd,
            isWholeChapter: false,
            inheritedBook: false,
            origin: 'user',
            confidence: 1,
            sourceRef: r.id,
            text: texts[i],
          })),
        },
      ],
    },
  };
}
