import type { SQLiteDatabase } from 'expo-sqlite';

import { APP_SCHEMA_SQL, migrateAppDb } from '../schema';
import * as referencesModule from '../references';
import { createTestAppDb, hasBetterSqlite3 } from './testAppDbAdapter';

jest.mock('../references', () => {
  const actual = jest.requireActual('../references');
  return { ...actual, backfillNoteReferences: jest.fn(actual.backfillNoteReferences) };
});

const backfillNoteReferences = referencesModule.backfillNoteReferences as jest.Mock;

const maybeDescribe = hasBetterSqlite3() ? describe : describe.skip;

async function seedAtVersion2(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(APP_SCHEMA_SQL);
  await db.runAsync(
    `INSERT INTO app_meta (key, value) VALUES ('schema_version', '2')`
  );

  const now = Date.now();
  await db.runAsync(
    `INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at)
     VALUES ('f1', 'Sermon Notes', NULL, 0, ?, ?)`,
    [now, now]
  );

  const doc = {
    version: 1,
    blocks: [
      { id: 'b1', type: 'paragraph', text: 'Great sermon today.' },
      { id: 'b2', type: 'scripture', refId: 'r1', label: 'John 3:16' },
    ],
  };
  await db.runAsync(
    `INSERT INTO notes (id, title, content, plain_text, folder_id, favorite, created_at, updated_at, deleted_at)
     VALUES ('n1', 'Sunday notes', ?, 'Great sermon today. John 3:16', 'f1', 0, ?, ?, NULL)`,
    [JSON.stringify(doc), now, now]
  );

  await db.runAsync(`INSERT INTO tags (id, name) VALUES ('t1', 'sermon')`);
  await db.runAsync(`INSERT INTO note_tags (note_id, tag_id) VALUES ('n1', 't1')`);
}

async function notesIndexNames(db: SQLiteDatabase): Promise<string[]> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA index_list(notes)`);
  return rows.map((r) => r.name);
}

async function schemaVersion(db: SQLiteDatabase): Promise<string | undefined> {
  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_meta WHERE key = 'schema_version'`
  );
  return row?.value;
}

maybeDescribe('migrateAppDb', () => {
  beforeEach(() => {
    backfillNoteReferences.mockClear();
  });

  it('migrates v2 -> v5 preserving existing data and backfilling references', async () => {
    const db = createTestAppDb();
    await seedAtVersion2(db);

    await migrateAppDb(db);

    expect(await schemaVersion(db)).toBe('5');

    const folder = await db.getFirstAsync(`SELECT id FROM folders WHERE id = 'f1'`);
    expect(folder).not.toBeNull();

    const note = await db.getFirstAsync<{ title: string; speaker: string }>(
      `SELECT title, speaker FROM notes WHERE id = 'n1'`
    );
    expect(note?.title).toBe('Sunday notes');
    expect(note?.speaker).toBe('');

    const tagLink = await db.getFirstAsync(
      `SELECT 1 as hit FROM note_tags WHERE note_id = 'n1' AND tag_id = 't1'`
    );
    expect(tagLink).not.toBeNull();

    const refs = await db.getAllAsync<{
      book_id: number;
      chapter: number;
      verse_start: number;
    }>(`SELECT book_id, chapter, verse_start FROM note_references WHERE note_id = 'n1'`);
    expect(refs).toHaveLength(1);
    expect(refs[0]).toMatchObject({ book_id: 43, chapter: 3, verse_start: 16 });

    const indexNames = await notesIndexNames(db);
    expect(indexNames).toEqual(
      expect.arrayContaining(['idx_notes_folder', 'idx_notes_updated', 'idx_notes_favorite'])
    );
  });

  it('adds the curated-topic tables on the way to v5', async () => {
    const db = createTestAppDb();
    await seedAtVersion2(db);

    await migrateAppDb(db);

    const tables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('user_topics','user_topic_refs')`
    );
    expect(tables.map((t) => t.name).sort()).toEqual(['user_topic_refs', 'user_topics']);

    // The dedup index has to survive the migration too, or a topic can collect
    // the same passage twice.
    const indexes = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'user_topic_refs'`
    );
    expect(indexes.map((i) => i.name)).toEqual(
      expect.arrayContaining(['idx_user_topic_refs_passage'])
    );
  });

  it('is a no-op on a database already at the current version', async () => {
    const db = createTestAppDb();
    await seedAtVersion2(db);
    await migrateAppDb(db);
    expect(await schemaVersion(db)).toBe('5');

    // Second open should skip every step (nothing to backfill, no re-run).
    backfillNoteReferences.mockClear();
    await migrateAppDb(db);
    expect(await schemaVersion(db)).toBe('5');
    expect(backfillNoteReferences).not.toHaveBeenCalled();
  });

  it('rolls back the entire v3 step atomically when it fails, and recovers on retry', async () => {
    const db = createTestAppDb();
    await seedAtVersion2(db);

    backfillNoteReferences.mockImplementationOnce(async () => {
      throw new Error('Simulated failure during backfill');
    });

    await expect(migrateAppDb(db)).rejects.toThrow('Simulated failure during backfill');

    // Version bump and index creation must not have landed — the whole step rolled back.
    expect(await schemaVersion(db)).toBe('2');
    const indexNamesAfterFailure = await notesIndexNames(db);
    expect(indexNamesAfterFailure).not.toEqual(
      expect.arrayContaining(['idx_notes_folder'])
    );
    const refsAfterFailure = await db.getAllAsync(
      `SELECT * FROM note_references WHERE note_id = 'n1'`
    );
    expect(refsAfterFailure).toHaveLength(0);

    // Retry with the fault removed — should now succeed cleanly through v5.
    await migrateAppDb(db);
    expect(await schemaVersion(db)).toBe('5');
    const indexNamesAfterRetry = await notesIndexNames(db);
    expect(indexNamesAfterRetry).toEqual(
      expect.arrayContaining(['idx_notes_folder', 'idx_notes_updated', 'idx_notes_favorite'])
    );
    const refsAfterRetry = await db.getAllAsync(
      `SELECT * FROM note_references WHERE note_id = 'n1'`
    );
    expect(refsAfterRetry).toHaveLength(1);
  });
});

describe('migrateAppDb test guard', () => {
  it('documents why the suite above is skipped when better-sqlite3 is unavailable', () => {
    if (!hasBetterSqlite3()) {
      // eslint-disable-next-line no-console
      console.warn('Skipping migrateAppDb tests — better-sqlite3 native module unavailable.');
    }
    expect(true).toBe(true);
  });
});
