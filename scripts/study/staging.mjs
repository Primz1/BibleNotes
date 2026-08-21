/**
 * Local staging store for study enrichment.
 *
 * Lives outside assets/ so `npm run build:study` cannot wipe pending reviews.
 * The shipped app never opens this file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const STAGING_PATH = path.join(__dirname, '..', '..', 'data', 'study-staging.db');

// v3 adds the denominational-neutrality rule to every stage. v2 drafts read
// Reformed on GRACE OF GOD and synergist on SALVATION -- two shipped notes that
// contradicted each other -- because only Stage 3 was told to stay descriptive,
// by which point Stage 2 had already systematised the evidence.
export const PROMPT_VERSION = 'v3-scripture-neutral';

export const SUMMARY_TABLE = `
  CREATE TABLE IF NOT EXISTS study_topic_summaries (
    id            INTEGER PRIMARY KEY,
    topic_id      INTEGER NOT NULL,
    topic_name    TEXT NOT NULL,
    facet_id      INTEGER,
    summary       TEXT NOT NULL,
    supporting_refs TEXT NOT NULL,
    origin        TEXT NOT NULL DEFAULT 'ai_summary',
    model         TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    confidence    REAL NOT NULL,
    contested     INTEGER NOT NULL DEFAULT 0,
    review_status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by   TEXT,
    reviewed_at   TEXT,
    edited_summary TEXT,
    UNIQUE(topic_id, prompt_version, facet_id)
  );
`;

export function openStagingDb(filePath = STAGING_PATH) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const db = new Database(filePath);
  db.exec(SUMMARY_TABLE);
  return db;
}

export const SHIPPABLE = new Set(['approved', 'edited']);

export function shippedText(row) {
  if (row.review_status === 'edited' && row.edited_summary?.trim()) {
    return row.edited_summary.trim();
  }
  return row.summary;
}
