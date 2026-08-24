import type { SQLiteDatabase } from 'expo-sqlite';

import { APP_SCHEMA_SQL } from '../schema';
import {
  findNoteIdByTitle,
  findOrCreateNoteByTitle,
  getBacklinks,
  syncLinksFromLabels,
} from '../links';
import { syncReferencesFromDocument } from '../references';
import type { EditorDocument } from '@/src/types/blocks';
import { createTestAppDb, hasBetterSqlite3 } from './testAppDbAdapter';

// expo-crypto's randomUUID is mocked to undefined under jest-expo, which would
// insert rows with a NULL id and make "did it create a note?" unanswerable.
let mockIdCounter = 0;
jest.mock('@/src/utils/id', () => ({
  createId: () => `generated-${++mockIdCounter}`,
  now: () => 1_700_000_000_000,
}));

const maybeDescribe = hasBetterSqlite3() ? describe : describe.skip;

async function seedNote(db: SQLiteDatabase, id: string, title: string): Promise<void> {
  const ts = Date.now();
  await db.runAsync(
    `INSERT INTO notes (id, title, content, plain_text, folder_id, template, favorite, created_at, updated_at, deleted_at)
     VALUES (?, ?, '{"version":1,"blocks":[]}', '', NULL, NULL, 0, ?, ?, NULL)`,
    [id, title, ts, ts]
  );
}

async function noteCount(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM notes WHERE deleted_at IS NULL`
  );
  return row?.n ?? 0;
}

maybeDescribe('syncLinksFromLabels', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    db = createTestAppDb();
    await db.execAsync(APP_SCHEMA_SQL);
    await seedNote(db, 'source', 'Sermon on James');
  });

  it('links a label that matches an existing note', async () => {
    await seedNote(db, 'target', 'Faith');

    const unresolved = await syncLinksFromLabels(db, 'source', ['Faith']);

    expect(unresolved).toEqual([]);
    expect(await getBacklinks(db, 'target')).toEqual([
      { id: 'source', title: 'Sermon on James' },
    ]);
  });

  it('never creates a note for an unmatched label', async () => {
    // This ran on every autosave. Creating here is what left `F`, `Fa`, `Fai`
    // behind while the user was still typing `[[Faith]]`.
    const before = await noteCount(db);

    const unresolved = await syncLinksFromLabels(db, 'source', ['Faith']);

    expect(unresolved).toEqual(['Faith']);
    expect(await noteCount(db)).toBe(before);
    expect(await findNoteIdByTitle(db, 'Faith')).toBeNull();
  });

  it('reports every unmatched label, and keeps the matched ones linked', async () => {
    await seedNote(db, 'target', 'Grace');

    const unresolved = await syncLinksFromLabels(db, 'source', ['Grace', 'Faith', 'Hope']);

    expect(unresolved).toEqual(['Faith', 'Hope']);
    expect(await noteCount(db)).toBe(2);
    expect(await getBacklinks(db, 'target')).toHaveLength(1);
  });

  it('strips the brackets before matching', async () => {
    await seedNote(db, 'target', 'Faith');
    expect(await syncLinksFromLabels(db, 'source', ['[[Faith]]'])).toEqual([]);
  });

  it('ignores blank labels rather than reporting them as unresolved', async () => {
    expect(await syncLinksFromLabels(db, 'source', ['', '   ', '[[]]'])).toEqual([]);
  });

  it('drops links whose label was removed from the note', async () => {
    await seedNote(db, 'target', 'Faith');
    await syncLinksFromLabels(db, 'source', ['Faith']);

    await syncLinksFromLabels(db, 'source', []);

    expect(await getBacklinks(db, 'target')).toEqual([]);
  });
});

maybeDescribe('findOrCreateNoteByTitle', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    db = createTestAppDb();
    await db.execAsync(APP_SCHEMA_SQL);
  });

  it('creates the note when the confirmed path asks for it', async () => {
    const id = await findOrCreateNoteByTitle(db, 'Faith');
    expect(await findNoteIdByTitle(db, 'Faith')).toBe(id);
    expect(await noteCount(db)).toBe(1);
  });

  it('reuses an existing note instead of making a duplicate', async () => {
    await seedNote(db, 'target', 'Faith');
    expect(await findOrCreateNoteByTitle(db, 'Faith')).toBe('target');
    expect(await noteCount(db)).toBe(1);
  });

  it('matches case-insensitively, so [[faith]] finds "Faith"', async () => {
    await seedNote(db, 'target', 'Faith');
    expect(await findOrCreateNoteByTitle(db, 'faith')).toBe('target');
    expect(await noteCount(db)).toBe(1);
  });
});

maybeDescribe('note references from inline marks', () => {
  let db: SQLiteDatabase;

  beforeEach(async () => {
    db = createTestAppDb();
    await db.execAsync(APP_SCHEMA_SQL);
    await seedNote(db, 'n1', 'Sermon');
  });

  async function refsFor(noteId: string) {
    return db.getAllAsync<{ book_id: number; chapter: number; verse_start: number }>(
      `SELECT book_id, chapter, verse_start FROM note_references WHERE note_id = ?
       ORDER BY book_id, chapter, verse_start`,
      [noteId]
    );
  }

  it('indexes a reference written inline, not just one in a scripture block', async () => {
    // An inline ref is a real reference in the note; if only scripture blocks
    // were collected it would be invisible to the Scripture Index.
    await syncReferencesFromDocument(db, 'n1', {
      version: 1,
      blocks: [
        {
          id: 'b1',
          type: 'paragraph',
          text: 'Seek God before you act 1sam30:8',
          marks: [{ type: 'ref', start: 24, end: 32, label: '1 Samuel 30:8' }],
        },
      ],
    });

    expect(await refsFor('n1')).toEqual([{ book_id: 9, chapter: 30, verse_start: 8 }]);
  });

  it('indexes inline marks and scripture blocks through the same path', async () => {
    await syncReferencesFromDocument(db, 'n1', {
      version: 1,
      blocks: [
        {
          id: 'b1',
          type: 'paragraph',
          text: 'rock ps18v2',
          marks: [{ type: 'ref', start: 5, end: 11, label: 'Psalms 18:2' }],
        },
        { id: 'b2', type: 'scripture', refId: 'r1', label: 'John 3:16' },
      ],
    });

    expect(await refsFor('n1')).toEqual([
      { book_id: 19, chapter: 18, verse_start: 2 },
      { book_id: 43, chapter: 3, verse_start: 16 },
    ]);
  });

  it('drops the reference when the mark is gone', async () => {
    const doc = (marks: { type: 'ref'; start: number; end: number; label: string }[]) =>
      ({
        version: 1,
        blocks: [{ id: 'b1', type: 'paragraph', text: 'rock ps18v2', marks }],
      }) satisfies EditorDocument;

    await syncReferencesFromDocument(db, 'n1', doc([
      { type: 'ref', start: 5, end: 11, label: 'Psalms 18:2' },
    ]));
    expect(await refsFor('n1')).toHaveLength(1);

    await syncReferencesFromDocument(db, 'n1', doc([]));
    expect(await refsFor('n1')).toEqual([]);
  });
});
