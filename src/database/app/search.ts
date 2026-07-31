import type { SQLiteDatabase } from 'expo-sqlite';

import type { Tag } from '@/src/types/models';
import { extractPreviewRefs } from '@/src/utils/plainText';
import {
  buildFtsAndQuery,
  buildFtsOrQuery,
  normalizeSearchText,
  tokenizeSearch,
} from '@/src/utils/searchQuery';

export type NoteSearchHit = {
  id: string;
  title: string;
  snippet: string;
  folderName: string | null;
  previewRefs: string[];
};

export type TagSearchHit = Tag & { count: number };

export type SearchResults = {
  notes: NoteSearchHit[];
  tags: TagSearchHit[];
};

function mapNoteRows(
  rows: { id: string; title: string; plain_text: string; folder_name: string | null }[]
): NoteSearchHit[] {
  return rows.map((row) => ({
    id: row.id,
    title: row.title || 'Untitled',
    snippet: row.plain_text.slice(0, 120),
    folderName: row.folder_name,
    previewRefs: extractPreviewRefs(row.plain_text),
  }));
}

async function ftsNotes(db: SQLiteDatabase, match: string): Promise<NoteSearchHit[]> {
  const rows = await db.getAllAsync<{
    id: string;
    title: string;
    plain_text: string;
    folder_name: string | null;
  }>(
    `SELECT n.id, n.title, n.plain_text, f.name AS folder_name
     FROM notes_fts
     JOIN notes n ON n.rowid = notes_fts.rowid
     LEFT JOIN folders f ON f.id = n.folder_id
     WHERE notes_fts MATCH ? AND n.deleted_at IS NULL
     ORDER BY rank
     LIMIT 40`,
    [match]
  );
  return mapNoteRows(rows);
}

async function likeNotes(db: SQLiteDatabase, query: string): Promise<NoteSearchHit[]> {
  const tokens = tokenizeSearch(query);
  if (!tokens.length) return [];

  // Match if title/body contains ANY token (rush-friendly).
  const likes = tokens.map((t) => `%${t}%`);
  const where = tokens
    .map(() => `(n.title LIKE ? OR n.plain_text LIKE ?)`)
    .join(' OR ');
  const params = likes.flatMap((l) => [l, l]);

  const rows = await db.getAllAsync<{
    id: string;
    title: string;
    plain_text: string;
    folder_name: string | null;
  }>(
    `SELECT n.id, n.title, n.plain_text, f.name AS folder_name
     FROM notes n
     LEFT JOIN folders f ON f.id = n.folder_id
     WHERE n.deleted_at IS NULL AND (${where})
     ORDER BY n.updated_at DESC
     LIMIT 40`,
    params
  );
  return mapNoteRows(rows);
}

export async function searchAll(
  db: SQLiteDatabase,
  query: string
): Promise<SearchResults> {
  const q = normalizeSearchText(query);
  if (!q) return { notes: [], tags: [] };

  let notes: NoteSearchHit[] = [];
  const andQ = buildFtsAndQuery(q);
  const orQ = buildFtsOrQuery(q);

  if (andQ) {
    try {
      notes = await ftsNotes(db, andQ);
    } catch {
      notes = [];
    }
  }

  if (!notes.length && orQ && orQ !== andQ) {
    try {
      notes = await ftsNotes(db, orQ);
    } catch {
      notes = [];
    }
  }

  if (!notes.length) {
    notes = await likeNotes(db, q);
  }

  const tagNeedle = `%${q.replace(/^#/, '')}%`;
  const tags = await db.getAllAsync<TagSearchHit>(
    `SELECT t.id, t.name, COUNT(nt.note_id) AS count
     FROM tags t
     LEFT JOIN note_tags nt ON nt.tag_id = t.id
     LEFT JOIN notes n ON n.id = nt.note_id AND n.deleted_at IS NULL
     WHERE t.name LIKE ?
     GROUP BY t.id
     ORDER BY t.name COLLATE NOCASE
     LIMIT 20`,
    [tagNeedle]
  );

  return { notes, tags };
}
