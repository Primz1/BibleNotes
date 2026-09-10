import type { SQLiteDatabase } from 'expo-sqlite';

import { APP_SCHEMA_SQL, migrateAppDb } from '../schema';
import {
  addUserTopicRef,
  addUserTopicRefs,
  createUserTopic,
  deleteUserTopic,
  findUserTopicBySlug,
  listUserTopicRefs,
  listUserTopics,
  removeUserTopicRef,
  renameUserTopic,
  searchUserTopics,
  setUserTopicRefNote,
  topicSlug,
} from '../userTopics';
import { createTestAppDb, hasBetterSqlite3 } from './testAppDbAdapter';

let mockIdCounter = 0;
jest.mock('@/src/utils/id', () => ({
  createId: () => `id-${++mockIdCounter}`,
  now: () => 1_700_000_000_000,
}));

const maybeDescribe = hasBetterSqlite3() ? describe : describe.skip;

describe('topicSlug', () => {
  it('normalizes the way study_topics.slug was built', () => {
    expect(topicSlug('Sit')).toBe('sit');
    expect(topicSlug('  Fear of the LORD  ')).toBe('fear-of-the-lord');
    expect(topicSlug('ABSTINENCE, TOTAL')).toBe('abstinence-total');
  });

  it('returns empty for a name with nothing usable in it', () => {
    expect(topicSlug('   ')).toBe('');
    expect(topicSlug('!!!')).toBe('');
  });
});

maybeDescribe('user topics', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    db = createTestAppDb();
    await db.execAsync(APP_SCHEMA_SQL);
    await migrateAppDb(db);
  });

  it('creates a topic and lists it', async () => {
    const topic = await createUserTopic(db, 'Sit');
    expect(topic.slug).toBe('sit');
    expect(topic.refCount).toBe(0);

    const all = await listUserTopics(db);
    expect(all.map((t) => t.name)).toEqual(['Sit']);
  });

  it('returns the existing topic instead of creating a near-duplicate', async () => {
    const first = await createUserTopic(db, 'Sit');
    const again = await createUserTopic(db, '  sit  ');
    expect(again.id).toBe(first.id);
    expect(await listUserTopics(db)).toHaveLength(1);
  });

  it('refuses a nameless topic', async () => {
    await expect(createUserTopic(db, '   ')).rejects.toThrow(/needs a name/i);
  });

  it('counts refs on the topic row', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });
    await addUserTopicRef(db, topic.id, { bookId: 40, chapter: 5, verseStart: 1, verseEnd: 3 });

    const [listed] = await listUserTopics(db);
    expect(listed.refCount).toBe(2);
  });

  it('ignores a passage already in the topic rather than duplicating it', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });

    expect(await listUserTopicRefs(db, topic.id)).toHaveLength(1);
  });

  it('dedupes single verses too, where verse_end is NULL', async () => {
    // SQLite treats NULLs as distinct, so the unique index has to COALESCE —
    // without that these are two rows.
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1, verseEnd: null });
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });

    expect(await listUserTopicRefs(db, topic.id)).toHaveLength(1);
  });

  it('treats a range as different from the single verse it starts at', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1, verseEnd: 3 });

    expect(await listUserTopicRefs(db, topic.id)).toHaveLength(2);
  });

  it('keeps insertion order via sort_order', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRefs(db, topic.id, [
      { bookId: 66, chapter: 1, verseStart: 1 },
      { bookId: 1, chapter: 1, verseStart: 1 },
      { bookId: 40, chapter: 1, verseStart: 1 },
    ]);

    const refs = await listUserTopicRefs(db, topic.id);
    expect(refs.map((r) => r.bookId)).toEqual([66, 1, 40]);
  });

  it('removes a single ref without touching the rest', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRefs(db, topic.id, [
      { bookId: 19, chapter: 1, verseStart: 1 },
      { bookId: 40, chapter: 1, verseStart: 1 },
    ]);
    const refs = await listUserTopicRefs(db, topic.id);
    await removeUserTopicRef(db, refs[0].id);

    const left = await listUserTopicRefs(db, topic.id);
    expect(left.map((r) => r.bookId)).toEqual([40]);
  });

  it('stores a per-ref note', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });
    const [ref] = await listUserTopicRefs(db, topic.id);
    await setUserTopicRefNote(db, ref.id, 'sitting in the seat of scoffers');

    const [updated] = await listUserTopicRefs(db, topic.id);
    expect(updated.note).toBe('sitting in the seat of scoffers');
  });

  it('takes its refs with it when deleted', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await addUserTopicRef(db, topic.id, { bookId: 19, chapter: 1, verseStart: 1 });
    await deleteUserTopic(db, topic.id);

    expect(await listUserTopics(db)).toHaveLength(0);
    expect(await listUserTopicRefs(db, topic.id)).toHaveLength(0);
  });

  it('renames, and moves the slug with the name', async () => {
    const topic = await createUserTopic(db, 'Sit');
    await renameUserTopic(db, topic.id, 'Sitting Before God');

    expect(await findUserTopicBySlug(db, 'sit')).toBeNull();
    const found = await findUserTopicBySlug(db, 'sitting-before-god');
    expect(found?.name).toBe('Sitting Before God');
  });

  it('refuses a rename onto another topic', async () => {
    await createUserTopic(db, 'Grace');
    const other = await createUserTopic(db, 'Sit');
    await expect(renameUserTopic(db, other.id, 'grace')).rejects.toThrow(/already have a topic/i);
  });

  describe('search', () => {
    beforeEach(async () => {
      await createUserTopic(db, 'Sit');
      await createUserTopic(db, 'Sitting Before God');
      await createUserTopic(db, 'Quiet Sitting');
      await createUserTopic(db, 'Grace');
    });

    it('ranks a prefix match above an interior one', async () => {
      const hits = await searchUserTopics(db, 'sit');
      expect(hits[0].name).toBe('Sit');
      expect(hits.map((t) => t.name)).toContain('Quiet Sitting');
    });

    it('matches regardless of how the user capitalizes it', async () => {
      expect((await searchUserTopics(db, 'GRACE')).map((t) => t.name)).toEqual(['Grace']);
    });

    it('returns nothing for a blank query rather than everything', async () => {
      expect(await searchUserTopics(db, '   ')).toEqual([]);
    });
  });
});
