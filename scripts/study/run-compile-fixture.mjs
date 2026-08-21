/**
 * Fixture for the Jest suite — Jest cannot dynamically import this .mjs.
 * Exit 0 on pass, 1 on fail.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

import { compileEnrichment } from './compile-enrichment.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const bibleDbPath = path.join(root, 'assets', 'bible', 'bible.db');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'study-enr-'));
const studyPath = path.join(dir, 'study.db');
const stagingPath = path.join(dir, 'staging.db');

const study = new Database(studyPath);
study.exec(`
  CREATE TABLE study_topics (id INTEGER PRIMARY KEY, name TEXT, section TEXT, slug TEXT, source TEXT, ref_count INTEGER DEFAULT 0);
  CREATE TABLE study_topic_entries (id INTEGER PRIMARY KEY, topic_id INTEGER, ordinal INTEGER, label TEXT, source_ref TEXT);
  INSERT INTO study_topics (id, name, section, slug, source, ref_count) VALUES (1, 'FAITH', 'F', 'faith', 'naves', 1);
`);
study.close();

const staging = new Database(stagingPath);
staging.exec(`
  CREATE TABLE study_topic_summaries (
    id INTEGER PRIMARY KEY,
    topic_id INTEGER NOT NULL,
    topic_name TEXT NOT NULL,
    facet_id INTEGER,
    summary TEXT NOT NULL,
    supporting_refs TEXT NOT NULL,
    origin TEXT NOT NULL DEFAULT 'ai_summary',
    model TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    confidence REAL NOT NULL,
    contested INTEGER NOT NULL DEFAULT 0,
    review_status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by TEXT,
    reviewed_at TEXT,
    edited_summary TEXT
  );
  INSERT INTO study_topic_summaries
    (topic_id, topic_name, summary, supporting_refs, origin, model, prompt_version, confidence, contested, review_status)
  VALUES
    (1, 'FAITH', 'approved text', '[]', 'ai_summary', 'test', 'v1', 0.5, 0, 'approved'),
    (1, 'FAITH', 'pending text', '[]', 'ai_summary', 'test', 'v1-pending', 0.5, 1, 'pending'),
    (1, 'FAITH', 'rejected text', '[]', 'ai_summary', 'test', 'v1-rej', 0.5, 0, 'rejected');
`);
staging.close();

const result = compileEnrichment(studyPath, bibleDbPath, stagingPath);
if (result.bookMeta !== 66) {
  console.error(`expected 66 book_meta, got ${result.bookMeta}`);
  process.exit(1);
}

const check = new Database(studyPath, { readonly: true });
const rows = check.prepare(`SELECT summary, review_status FROM study_topic_summaries`).all();
const bad = check.prepare(`SELECT COUNT(*) c FROM study_topic_summaries WHERE review_status NOT IN ('approved','edited')`).get();
check.close();

if (rows.length !== 1 || rows[0].summary !== 'approved text' || rows[0].review_status !== 'approved') {
  console.error('expected only the approved summary to ship', rows);
  process.exit(1);
}
if (bad.c !== 0) {
  console.error('unreviewed rows shipped', bad);
  process.exit(1);
}

console.log('compileEnrichment: pending/rejected dropped; 66 book_meta shipped.');
