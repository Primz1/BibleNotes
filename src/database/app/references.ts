import type { SQLiteDatabase } from 'expo-sqlite';

import type { Block, EditorDocument } from '@/src/types/blocks';
import { formatReference, getBookById } from '@/src/utils/bookNames';
import { createId } from '@/src/utils/id';
import { parseReference } from '@/src/utils/parseReference';
import { parseDocument } from '@/src/utils/plainText';

export type NoteReference = {
  id: string;
  noteId: string;
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  translation: string;
};

export type ScriptureIndexEntry = {
  noteId: string;
  noteTitle: string;
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
  label: string;
};

export type ScriptureIndexChapter = {
  chapter: number;
  entries: ScriptureIndexEntry[];
};

export type ScriptureIndexBook = {
  bookId: number;
  bookName: string;
  chapters: ScriptureIndexChapter[];
};

export type NoteHit = {
  noteId: string;
  title: string;
};

type NoteReferenceRow = {
  id: string;
  note_id: string;
  book_id: number;
  chapter: number;
  verse_start: number;
  verse_end: number | null;
  translation: string;
};

function mapRef(row: NoteReferenceRow): NoteReference {
  return {
    id: row.id,
    noteId: row.note_id,
    bookId: row.book_id,
    chapter: row.chapter,
    verseStart: row.verse_start,
    verseEnd: row.verse_end,
    translation: row.translation,
  };
}

/**
 * Every reference a note carries, from both shapes it can take.
 *
 * Legacy `scripture` blocks, and inline `ref` marks on ordinary lines — which
 * are how references are written now. Missing the marks here would make an
 * inline verse invisible to the Scripture Index and to the reader's "notes on
 * this chapter", even though it is plainly a reference in the note.
 */
function collectScriptureLabels(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.type === 'scripture' && b.label?.trim()) {
      out.push(b.label.trim());
    }
    const marks = (b as { marks?: { type: string; label?: string }[] }).marks;
    if (marks?.length) {
      for (const m of marks) {
        if (m.type === 'ref' && m.label?.trim()) out.push(m.label.trim());
      }
    }
    if (b.type === 'section') {
      out.push(...collectScriptureLabels(b.children));
    }
  }
  return out;
}

function dedupeKey(
  bookId: number,
  chapter: number,
  verseStart: number,
  verseEnd: number | null
): string {
  return `${bookId}:${chapter}:${verseStart}:${verseEnd ?? ''}`;
}

export async function listNoteReferences(
  db: SQLiteDatabase,
  noteId: string
): Promise<NoteReference[]> {
  const rows = await db.getAllAsync<NoteReferenceRow>(
    `SELECT * FROM note_references WHERE note_id = ? ORDER BY book_id, chapter, verse_start`,
    [noteId]
  );
  return rows.map(mapRef);
}

export async function insertNoteReference(
  db: SQLiteDatabase,
  input: {
    noteId: string;
    bookId: number;
    chapter: number;
    verseStart: number;
    verseEnd?: number | null;
    translation?: string;
  }
): Promise<NoteReference> {
  const id = createId();
  await db.runAsync(
    `INSERT INTO note_references (
      id, note_id, book_id, chapter, verse_start, verse_end, translation
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      input.noteId,
      input.bookId,
      input.chapter,
      input.verseStart,
      input.verseEnd ?? null,
      input.translation ?? 'WEB',
    ]
  );
  const row = await db.getFirstAsync<NoteReferenceRow>(
    `SELECT * FROM note_references WHERE id = ?`,
    [id]
  );
  return mapRef(row!);
}

export async function noteHasReference(
  db: SQLiteDatabase,
  noteId: string,
  bookId: number,
  chapter: number,
  verseStart: number,
  verseEnd?: number | null
): Promise<boolean> {
  const row = await db.getFirstAsync<{ id: string }>(
    `SELECT id FROM note_references
     WHERE note_id = ? AND book_id = ? AND chapter = ? AND verse_start = ?
       AND ((verse_end IS NULL AND ? IS NULL) OR verse_end = ?)`,
    [noteId, bookId, chapter, verseStart, verseEnd ?? null, verseEnd ?? null]
  );
  return !!row;
}

/**
 * Replace note_references for a note from scripture blocks in the document —
 * the raw delete+insert body, with no transaction of its own. Callers that
 * already hold an open transaction (e.g. a migration step) must use this
 * directly; everyone else should call `syncReferencesFromDocument`.
 */
async function syncReferencesFromDocumentUnsafe(
  db: SQLiteDatabase,
  noteId: string,
  document: EditorDocument,
  translation = 'WEB'
): Promise<void> {
  const labels = collectScriptureLabels(document.blocks);
  const seen = new Set<string>();
  const rows: {
    bookId: number;
    chapter: number;
    verseStart: number;
    verseEnd: number | null;
  }[] = [];

  for (const label of labels) {
    const parsed = parseReference(label);
    if (!parsed) continue;
    const verseEnd = parsed.verseEnd ?? null;
    const key = dedupeKey(parsed.bookId, parsed.chapter, parsed.verseStart, verseEnd);
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      bookId: parsed.bookId,
      chapter: parsed.chapter,
      verseStart: parsed.verseStart,
      verseEnd,
    });
  }

  await db.runAsync(`DELETE FROM note_references WHERE note_id = ?`, [noteId]);
  for (const row of rows) {
    await db.runAsync(
      `INSERT INTO note_references (
        id, note_id, book_id, chapter, verse_start, verse_end, translation
      ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        createId(),
        noteId,
        row.bookId,
        row.chapter,
        row.verseStart,
        row.verseEnd,
        translation,
      ]
    );
  }
}

/**
 * Replace note_references for a note from scripture blocks in the document
 * (mirrors wiki link sync). Wraps the update in its own transaction — do not
 * call this from inside another transaction (use the unsafe variant there).
 */
export async function syncReferencesFromDocument(
  db: SQLiteDatabase,
  noteId: string,
  document: EditorDocument,
  translation = 'WEB'
): Promise<void> {
  await db.withTransactionAsync(() =>
    syncReferencesFromDocumentUnsafe(db, noteId, document, translation)
  );
}

/**
 * One-shot: rebuild note_references from all non-deleted notes' scripture
 * blocks. Called from inside a migration step, which already holds an open
 * transaction on `db` — uses the unsafe variant to avoid nesting BEGIN.
 */
export async function backfillNoteReferences(db: SQLiteDatabase): Promise<void> {
  const notes = await db.getAllAsync<{ id: string; content: string }>(
    `SELECT id, content FROM notes WHERE deleted_at IS NULL`
  );
  for (const note of notes) {
    try {
      const doc = parseDocument(note.content);
      await syncReferencesFromDocumentUnsafe(db, note.id, doc);
    } catch {
      // Skip corrupt documents
    }
  }
}

/** Personal Scripture Index: refs joined to notes, grouped by book → chapter. */
export async function listReferencesGrouped(
  db: SQLiteDatabase
): Promise<ScriptureIndexBook[]> {
  const rows = await db.getAllAsync<{
    note_id: string;
    note_title: string;
    book_id: number;
    chapter: number;
    verse_start: number;
    verse_end: number | null;
  }>(
    `SELECT r.note_id, n.title AS note_title, r.book_id, r.chapter,
            r.verse_start, r.verse_end
     FROM note_references r
     JOIN notes n ON n.id = r.note_id
     WHERE n.deleted_at IS NULL
     ORDER BY r.book_id, r.chapter, r.verse_start, n.title COLLATE NOCASE`
  );

  const books: ScriptureIndexBook[] = [];
  let currentBook: ScriptureIndexBook | null = null;
  let currentChapter: ScriptureIndexChapter | null = null;

  for (const row of rows) {
    if (!currentBook || currentBook.bookId !== row.book_id) {
      currentBook = {
        bookId: row.book_id,
        bookName: getBookById(row.book_id)?.name ?? `Book ${row.book_id}`,
        chapters: [],
      };
      books.push(currentBook);
      currentChapter = null;
    }
    if (!currentChapter || currentChapter.chapter !== row.chapter) {
      currentChapter = { chapter: row.chapter, entries: [] };
      currentBook.chapters.push(currentChapter);
    }
    currentChapter.entries.push({
      noteId: row.note_id,
      noteTitle: row.note_title.trim() || 'Untitled',
      bookId: row.book_id,
      chapter: row.chapter,
      verseStart: row.verse_start,
      verseEnd: row.verse_end,
      label: formatReference(
        row.book_id,
        row.chapter,
        row.verse_start,
        row.verse_end
      ),
    });
  }

  return books;
}

/**
 * Notes linked to any verse in a chapter. Expands verse ranges into a map
 * keyed by verse number (for Bible reader backlinks).
 */
export async function listNotesForChapter(
  db: SQLiteDatabase,
  bookId: number,
  chapter: number
): Promise<Map<number, NoteHit[]>> {
  const rows = await db.getAllAsync<{
    note_id: string;
    title: string;
    verse_start: number;
    verse_end: number | null;
  }>(
    `SELECT r.note_id, n.title, r.verse_start, r.verse_end
     FROM note_references r
     JOIN notes n ON n.id = r.note_id
     WHERE r.book_id = ? AND r.chapter = ? AND n.deleted_at IS NULL
     ORDER BY r.verse_start, n.title COLLATE NOCASE`,
    [bookId, chapter]
  );

  const map = new Map<number, NoteHit[]>();

  for (const row of rows) {
    const start = row.verse_start;
    const end = row.verse_end != null && row.verse_end >= start ? row.verse_end : start;
    const hit: NoteHit = {
      noteId: row.note_id,
      title: row.title.trim() || 'Untitled',
    };
    for (let v = start; v <= end; v++) {
      const list = map.get(v) ?? [];
      if (!list.some((n) => n.noteId === hit.noteId)) {
        list.push(hit);
        map.set(v, list);
      }
    }
  }

  return map;
}
