import type { SQLiteDatabase } from 'expo-sqlite';

import { backfillNoteReferences } from '@/src/database/app/references';

export const APP_SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS folders (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  parent_id   TEXT REFERENCES folders(id) ON DELETE CASCADE,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS notes (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL DEFAULT '',
  content     TEXT NOT NULL DEFAULT '',
  plain_text  TEXT NOT NULL DEFAULT '',
  folder_id   TEXT REFERENCES folders(id) ON DELETE SET NULL,
  template    TEXT,
  favorite    INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted_at  INTEGER
);

CREATE TABLE IF NOT EXISTS tags (
  id    TEXT PRIMARY KEY,
  name  TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS note_tags (
  note_id  TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  tag_id   TEXT NOT NULL REFERENCES tags(id)  ON DELETE CASCADE,
  PRIMARY KEY (note_id, tag_id)
);

CREATE TABLE IF NOT EXISTS note_references (
  id           TEXT PRIMARY KEY,
  note_id      TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  book_id      INTEGER NOT NULL,
  chapter      INTEGER NOT NULL,
  verse_start  INTEGER NOT NULL,
  verse_end    INTEGER,
  translation  TEXT NOT NULL DEFAULT 'WEB'
);

CREATE TABLE IF NOT EXISTS note_links (
  source_id  TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  PRIMARY KEY (source_id, target_id)
);

CREATE TABLE IF NOT EXISTS app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id             TEXT PRIMARY KEY,
  note_id        TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL,
  local_path     TEXT NOT NULL,
  remote_url     TEXT,
  duration_ms    INTEGER,
  transcript     TEXT,
  transcribed_at INTEGER,
  created_at     INTEGER NOT NULL
);
`;

export const FTS_SQL = `
CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
  title,
  plain_text,
  content='notes',
  content_rowid='rowid'
);

CREATE TRIGGER IF NOT EXISTS notes_ai AFTER INSERT ON notes BEGIN
  INSERT INTO notes_fts(rowid, title, plain_text)
  VALUES (new.rowid, new.title, new.plain_text);
END;

CREATE TRIGGER IF NOT EXISTS notes_ad AFTER DELETE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, title, plain_text)
  VALUES ('delete', old.rowid, old.title, old.plain_text);
END;

CREATE TRIGGER IF NOT EXISTS notes_au AFTER UPDATE ON notes BEGIN
  INSERT INTO notes_fts(notes_fts, rowid, title, plain_text)
  VALUES ('delete', old.rowid, old.title, old.plain_text);
  INSERT INTO notes_fts(rowid, title, plain_text)
  VALUES (new.rowid, new.title, new.plain_text);
END;
`;

export async function migrateAppDb(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(APP_SCHEMA_SQL);

  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_meta WHERE key = 'schema_version'`
  );
  const version = row ? Number(row.value) : 0;

  if (version < 1) {
    // FTS may already exist from a partial init — ignore "already exists" style failures carefully
    try {
      await db.execAsync(FTS_SQL);
    } catch {
      // If FTS already partially created, continue
    }
    await db.runAsync(
      `INSERT INTO app_meta (key, value) VALUES ('schema_version', '1')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
  }

  if (version < 2) {
    await db.execAsync(`
CREATE TABLE IF NOT EXISTS attachments (
  id             TEXT PRIMARY KEY,
  note_id        TEXT NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
  kind           TEXT NOT NULL,
  local_path     TEXT NOT NULL,
  remote_url     TEXT,
  duration_ms    INTEGER,
  transcript     TEXT,
  transcribed_at INTEGER,
  created_at     INTEGER NOT NULL
);
`);
    await db.runAsync(
      `INSERT INTO app_meta (key, value) VALUES ('schema_version', '2')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
  }

  if (version < 3) {
    await db.execAsync(`
CREATE INDEX IF NOT EXISTS idx_note_refs_passage
  ON note_references(book_id, chapter, verse_start);
CREATE INDEX IF NOT EXISTS idx_note_refs_note
  ON note_references(note_id);
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_favorite ON notes(favorite);
CREATE INDEX IF NOT EXISTS idx_attachments_note ON attachments(note_id);
`);
    await backfillNoteReferences(db);
    await db.runAsync(
      `INSERT INTO app_meta (key, value) VALUES ('schema_version', '3')
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`
    );
  }
}
