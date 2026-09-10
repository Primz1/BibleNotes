import type { SQLiteDatabase } from 'expo-sqlite';

import type { EditorDocument } from '@/src/types/blocks';
import type { Note, NoteListItem, NoteTemplate, Tag } from '@/src/types/models';
import { createId, now } from '@/src/utils/id';
import { rebuildNotePlainText } from '@/src/database/app/attachments';
import { syncReferencesFromDocument } from '@/src/database/app/references';
import {
  documentToPlainText,
  extractPreviewRefs,
  parseDocument,
  serializeDocument,
} from '@/src/utils/plainText';
import { emptyDocument } from '@/src/types/blocks';

type NoteRow = {
  id: string;
  title: string;
  content: string;
  plain_text: string;
  folder_id: string | null;
  template: string | null;
  favorite: number;
  speaker: string | null;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  folder_name?: string | null;
};

type NoteUpdateBaseRow = {
  title: string;
  speaker: string | null;
  content: string;
  folder_id: string | null;
  template: string | null;
  favorite: number;
};

function mapNote(row: NoteRow, tags: Tag[] = []): Note {
  return {
    id: row.id,
    title: row.title,
    content: parseDocument(row.content),
    plainText: row.plain_text,
    folderId: row.folder_id,
    template: (row.template as NoteTemplate) ?? null,
    favorite: row.favorite === 1,
    speaker: row.speaker ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at,
    tags,
  };
}

async function tagsForNotes(
  db: SQLiteDatabase,
  noteIds: string[]
): Promise<Map<string, Tag[]>> {
  const map = new Map<string, Tag[]>();
  if (noteIds.length === 0) return map;

  const placeholders = noteIds.map(() => '?').join(',');
  const rows = await db.getAllAsync<{
    note_id: string;
    id: string;
    name: string;
  }>(
    `SELECT nt.note_id, t.id, t.name
     FROM note_tags nt
     JOIN tags t ON t.id = nt.tag_id
     WHERE nt.note_id IN (${placeholders})
     ORDER BY t.name COLLATE NOCASE`,
    noteIds
  );

  for (const row of rows) {
    const list = map.get(row.note_id) ?? [];
    list.push({ id: row.id, name: row.name });
    map.set(row.note_id, list);
  }
  return map;
}

export async function listNotes(
  db: SQLiteDatabase,
  opts: { folderId?: string | null; tagId?: string | null; favoritesOnly?: boolean } = {}
): Promise<NoteListItem[]> {
  const where: string[] = ['n.deleted_at IS NULL'];
  const params: (string | number)[] = [];

  if (opts.folderId) {
    where.push('n.folder_id = ?');
    params.push(opts.folderId);
  }
  if (opts.favoritesOnly) {
    where.push('n.favorite = 1');
  }
  if (opts.tagId) {
    where.push(
      `EXISTS (SELECT 1 FROM note_tags nt WHERE nt.note_id = n.id AND nt.tag_id = ?)`
    );
    params.push(opts.tagId);
  }

  const rows = await db.getAllAsync<NoteRow>(
    `SELECT n.*, f.name AS folder_name
     FROM notes n
     LEFT JOIN folders f ON f.id = n.folder_id
     WHERE ${where.join(' AND ')}
     ORDER BY n.favorite DESC, n.updated_at DESC`,
    params
  );

  const tagMap = await tagsForNotes(
    db,
    rows.map((r) => r.id)
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title || 'Untitled',
    plainText: row.plain_text,
    folderId: row.folder_id,
    folderName: row.folder_name ?? null,
    template: (row.template as NoteTemplate) ?? null,
    favorite: row.favorite === 1,
    speaker: row.speaker ?? '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    tags: tagMap.get(row.id) ?? [],
    previewRefs: extractPreviewRefs(row.plain_text),
  }));
}

export async function getNote(db: SQLiteDatabase, id: string): Promise<Note | null> {
  const row = await db.getFirstAsync<NoteRow>(
    `SELECT * FROM notes WHERE id = ? AND deleted_at IS NULL`,
    [id]
  );
  if (!row) return null;
  const tagMap = await tagsForNotes(db, [id]);
  return mapNote(row, tagMap.get(id) ?? []);
}

export async function createNote(
  db: SQLiteDatabase,
  input: {
    title?: string;
    speaker?: string;
    folderId?: string | null;
    template?: NoteTemplate;
    content?: EditorDocument;
  } = {}
): Promise<Note> {
  const id = createId();
  const timestamp = now();
  const content = input.content ?? emptyDocument();
  const plainText = documentToPlainText(content);

  await db.runAsync(
    `INSERT INTO notes (
      id, title, content, plain_text, folder_id, template, favorite, speaker, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, NULL)`,
    [
      id,
      input.title ?? '',
      serializeDocument(content),
      plainText,
      input.folderId ?? null,
      input.template ?? null,
      input.speaker ?? '',
      timestamp,
      timestamp,
    ]
  );

  await syncReferencesFromDocument(db, id, content);
  return (await getNote(db, id))!;
}

export async function updateNote(
  db: SQLiteDatabase,
  id: string,
  patch: {
    title?: string;
    speaker?: string;
    content?: EditorDocument;
    folderId?: string | null;
    template?: NoteTemplate;
    favorite?: boolean;
  }
): Promise<Note | null> {
  const existing = await db.getFirstAsync<NoteUpdateBaseRow>(
    `SELECT title, speaker, content, folder_id, template, favorite
     FROM notes
     WHERE id = ? AND deleted_at IS NULL`,
    [id]
  );
  if (!existing) return null;

  const title = patch.title ?? existing.title;
  const speaker = patch.speaker !== undefined ? patch.speaker : existing.speaker ?? '';
  const content = patch.content ?? parseDocument(existing.content);
  const folderId = patch.folderId !== undefined ? patch.folderId : existing.folder_id;
  const template =
    patch.template !== undefined ? patch.template : (existing.template as NoteTemplate) ?? null;
  const favorite = patch.favorite !== undefined ? patch.favorite : existing.favorite === 1;
  const timestamp = now();

  await db.runAsync(
    `UPDATE notes
     SET title = ?, speaker = ?, content = ?, folder_id = ?, template = ?, favorite = ?, updated_at = ?
     WHERE id = ?`,
    [
      title,
      speaker,
      serializeDocument(content),
      folderId,
      template,
      favorite ? 1 : 0,
      timestamp,
      id,
    ]
  );

  // Include attachment transcripts so recorded sermons stay searchable.
  await rebuildNotePlainText(db, id, documentToPlainText(content));

  if (patch.content) {
    await syncReferencesFromDocument(db, id, content);
  }

  return getNote(db, id);
}

export async function softDeleteNote(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`UPDATE notes SET deleted_at = ?, updated_at = ? WHERE id = ?`, [
    now(),
    now(),
    id,
  ]);
}

/** Copy a note (new id). Tags + speaker are copied; favorite resets; attachments are not. */
export async function duplicateNote(db: SQLiteDatabase, id: string): Promise<Note | null> {
  const existing = await getNote(db, id);
  if (!existing) return null;

  const baseTitle = existing.title.trim() || 'Untitled';
  const copy = await createNote(db, {
    title: `${baseTitle} (copy)`,
    speaker: existing.speaker,
    folderId: existing.folderId,
    template: existing.template,
    content: existing.content,
  });

  if (existing.tags?.length) {
    await setNoteTags(
      db,
      copy.id,
      existing.tags.map((t) => t.name)
    );
  }

  return getNote(db, copy.id);
}

export async function setNoteTags(
  db: SQLiteDatabase,
  noteId: string,
  tagNames: string[]
): Promise<Tag[]> {
  const names = [
    ...new Set(
      tagNames
        .map((n) => n.trim().replace(/^#/, '').toLowerCase())
        .filter(Boolean)
    ),
  ];

  await db.runAsync(`DELETE FROM note_tags WHERE note_id = ?`, [noteId]);

  const tags: Tag[] = [];
  for (const name of names) {
    let tag = await db.getFirstAsync<Tag>(
      `SELECT id, name FROM tags WHERE name = ? COLLATE NOCASE`,
      [name]
    );
    if (!tag) {
      const id = createId();
      await db.runAsync(`INSERT INTO tags (id, name) VALUES (?, ?)`, [id, name]);
      tag = { id, name };
    }
    await db.runAsync(`INSERT OR IGNORE INTO note_tags (note_id, tag_id) VALUES (?, ?)`, [
      noteId,
      tag.id,
    ]);
    tags.push(tag);
  }
  return tags;
}
