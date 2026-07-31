import type { SQLiteDatabase } from 'expo-sqlite';

import { createId, now } from '@/src/utils/id';

export async function upsertNoteLink(
  db: SQLiteDatabase,
  sourceId: string,
  targetId: string
): Promise<void> {
  if (sourceId === targetId) return;
  await db.runAsync(
    `INSERT OR IGNORE INTO note_links (source_id, target_id) VALUES (?, ?)`,
    [sourceId, targetId]
  );
}

export async function findNoteIdByTitle(
  db: SQLiteDatabase,
  title: string
): Promise<string | null> {
  const row = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM notes WHERE deleted_at IS NULL AND title = ? COLLATE NOCASE LIMIT 1`,
    [title.trim()]
  );
  return row?.id ?? null;
}

export async function findOrCreateNoteByTitle(
  db: SQLiteDatabase,
  title: string
): Promise<string> {
  const existing = await findNoteIdByTitle(db, title);
  if (existing) return existing;
  const id = createId();
  const ts = now();
  const content = JSON.stringify({
    version: 1,
    blocks: [{ id: createId(), type: 'paragraph', text: '' }],
  });
  await db.runAsync(
    `INSERT INTO notes (id, title, content, plain_text, folder_id, template, favorite, created_at, updated_at, deleted_at)
     VALUES (?, ?, ?, '', NULL, NULL, 0, ?, ?, NULL)`,
    [id, title.trim(), content, ts, ts]
  );
  return id;
}

export async function getBacklinks(
  db: SQLiteDatabase,
  noteId: string
): Promise<{ id: string; title: string }[]> {
  return db.getAllAsync(
    `SELECT n.id, n.title
     FROM note_links l
     JOIN notes n ON n.id = l.source_id
     WHERE l.target_id = ? AND n.deleted_at IS NULL
     ORDER BY n.updated_at DESC`,
    [noteId]
  );
}

export async function getOutLinks(
  db: SQLiteDatabase,
  noteId: string
): Promise<{ id: string; title: string }[]> {
  return db.getAllAsync(
    `SELECT n.id, n.title
     FROM note_links l
     JOIN notes n ON n.id = l.target_id
     WHERE l.source_id = ? AND n.deleted_at IS NULL
     ORDER BY n.title COLLATE NOCASE`,
    [noteId]
  );
}

/** Sync [[wiki links]] from document labels into note_links. */
export async function syncLinksFromLabels(
  db: SQLiteDatabase,
  sourceId: string,
  labels: string[]
): Promise<void> {
  await db.runAsync(`DELETE FROM note_links WHERE source_id = ?`, [sourceId]);
  for (const label of labels) {
    const clean = label.replace(/^\[\[|\]\]$/g, '').trim();
    if (!clean) continue;
    const targetId = await findOrCreateNoteByTitle(db, clean);
    await upsertNoteLink(db, sourceId, targetId);
  }
}
