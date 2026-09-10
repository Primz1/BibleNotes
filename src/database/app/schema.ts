import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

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
  speaker     TEXT NOT NULL DEFAULT '',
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

CREATE TABLE IF NOT EXISTS user_topics (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_topic_refs (
  id          TEXT PRIMARY KEY,
  topic_id    TEXT NOT NULL REFERENCES user_topics(id) ON DELETE CASCADE,
  book_id     INTEGER NOT NULL,
  chapter     INTEGER NOT NULL,
  verse_start INTEGER NOT NULL,
  verse_end   INTEGER,
  note        TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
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

const ATTACHMENTS_SQL = `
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

/**
 * Topics the user curates themselves.
 *
 * Nave's ships in `study.db`, which is a bundled read-only asset — so anything
 * the user builds has to live here instead, and is merged into the topic list
 * at read time. `slug` mirrors `study_topics.slug` (lowercase, hyphenated) so
 * the same normalized prefix search works across both sources, and is UNIQUE
 * so a topic can't be created twice under different capitalisation.
 *
 * A ref is a passage, not verse text: same rule as `note_references`, so a
 * translation switch re-renders a curated topic without touching its rows.
 */
const USER_TOPICS_SQL = `
CREATE TABLE IF NOT EXISTS user_topics (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS user_topic_refs (
  id          TEXT PRIMARY KEY,
  topic_id    TEXT NOT NULL REFERENCES user_topics(id) ON DELETE CASCADE,
  book_id     INTEGER NOT NULL,
  chapter     INTEGER NOT NULL,
  verse_start INTEGER NOT NULL,
  verse_end   INTEGER,
  note        TEXT NOT NULL DEFAULT '',
  sort_order  INTEGER NOT NULL DEFAULT 0,
  created_at  INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_user_topic_refs_topic
  ON user_topic_refs(topic_id, sort_order);
-- One passage per topic; adding it twice is a no-op rather than a duplicate row.
-- COALESCE because SQLite treats NULLs as distinct: without it, two single-verse
-- rows (verse_end IS NULL) for the same passage would both be permitted.
CREATE UNIQUE INDEX IF NOT EXISTS idx_user_topic_refs_passage
  ON user_topic_refs(topic_id, book_id, chapter, verse_start, COALESCE(verse_end, verse_start));
`;

const INDEXES_SQL = `
CREATE INDEX IF NOT EXISTS idx_note_refs_passage
  ON note_references(book_id, chapter, verse_start);
CREATE INDEX IF NOT EXISTS idx_note_refs_note
  ON note_references(note_id);
CREATE INDEX IF NOT EXISTS idx_notes_folder ON notes(folder_id);
CREATE INDEX IF NOT EXISTS idx_notes_updated ON notes(updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_notes_favorite ON notes(favorite);
CREATE INDEX IF NOT EXISTS idx_attachments_note ON attachments(note_id);
`;

type MigrationStep = {
  version: number;
  run: (txn: SQLiteDatabase) => Promise<void>;
};

const STEPS: MigrationStep[] = [
  {
    version: 1,
    run: async (txn) => {
      // FTS may already exist from a partial init — ignore "already exists" style failures carefully
      try {
        await txn.execAsync(FTS_SQL);
      } catch {
        // If FTS already partially created, continue
      }
    },
  },
  {
    version: 2,
    run: async (txn) => {
      await txn.execAsync(ATTACHMENTS_SQL);
    },
  },
  {
    version: 3,
    run: async (txn) => {
      await txn.execAsync(INDEXES_SQL);
      await backfillNoteReferences(txn);
    },
  },
  {
    version: 4,
    run: async (txn) => {
      // Idempotent — older installs lack the column; fresh schemas already have it.
      const cols = await txn.getAllAsync<{ name: string }>(`PRAGMA table_info(notes)`);
      if (!cols.some((c) => c.name === 'speaker')) {
        await txn.execAsync(
          `ALTER TABLE notes ADD COLUMN speaker TEXT NOT NULL DEFAULT ''`
        );
      }
    },
  },
  {
    version: 5,
    run: async (txn) => {
      await txn.execAsync(USER_TOPICS_SQL);
    },
  },
];

/**
 * Runs a migration step atomically. `withExclusiveTransactionAsync` opens a
 * second dedicated connection and hands it to `run` as `txn` — every query
 * inside must go through that `txn`, not the outer `db`, or a nested BEGIN
 * throws. It isn't supported on web, so fall back to a same-connection
 * `withTransactionAsync` there; steps never start their own nested
 * transaction (they call the *Unsafe reference-sync variant), so both paths
 * are safe.
 */
async function runMigrationStep(db: SQLiteDatabase, step: MigrationStep): Promise<void> {
  const runAndBumpVersion = async (txn: SQLiteDatabase) => {
    await step.run(txn);
    await txn.runAsync(
      `INSERT INTO app_meta (key, value) VALUES ('schema_version', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [String(step.version)]
    );
  };

  if (Platform.OS === 'web') {
    await db.withTransactionAsync(() => runAndBumpVersion(db));
    return;
  }
  await db.withExclusiveTransactionAsync(runAndBumpVersion);
}

export async function migrateAppDb(db: SQLiteDatabase): Promise<void> {
  // Idempotent base schema — safe to run on every open regardless of version.
  await db.execAsync(APP_SCHEMA_SQL);

  const row = await db.getFirstAsync<{ value: string }>(
    `SELECT value FROM app_meta WHERE key = 'schema_version'`
  );
  let version = row ? Number(row.value) : 0;

  for (const step of STEPS) {
    if (version >= step.version) continue;
    // Each step's DDL + data migration + version bump commit or roll back
    // together — a throw anywhere leaves schema_version exactly where it
    // was, so a fixed retry is always safe.
    await runMigrationStep(db, step);
    version = step.version;
  }
}
