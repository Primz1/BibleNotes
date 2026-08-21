/**
 * Promote reviewed enrichment into bundled study.db.
 *
 * This is the only path from staging → shipped DB. pending/rejected rows
 * never copy. If any non-shippable summary still lands in study.db, that
 * is a build failure — not a report line.
 */
import Database from 'better-sqlite3';

import { BOOK_META } from './book-meta-data.mjs';
import { SHIPPABLE, STAGING_PATH, openStagingDb, shippedText } from './staging.mjs';

const BOOK_META_DDL = `
  CREATE TABLE IF NOT EXISTS book_meta (
    book_id    INTEGER PRIMARY KEY,
    author     TEXT,
    testament  TEXT NOT NULL,
    genre      TEXT,
    setting    TEXT,
    theme      TEXT,
    origin     TEXT NOT NULL DEFAULT 'curated',
    review_status TEXT NOT NULL DEFAULT 'pending',
    reviewed_by TEXT,
    reviewed_at TEXT
  );
`;

const SUMMARY_DDL = `
  CREATE TABLE IF NOT EXISTS study_topic_summaries (
    id            INTEGER PRIMARY KEY,
    topic_id      INTEGER NOT NULL REFERENCES study_topics(id),
    facet_id      INTEGER REFERENCES study_topic_entries(id),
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
    edited_summary TEXT
  );
`;

export function compileEnrichment(studyDbPath, bibleDbPath, stagingPath) {
  const study = new Database(studyDbPath);
  const bible = new Database(bibleDbPath, { readonly: true });

  study.exec(BOOK_META_DDL);
  study.exec(SUMMARY_DDL);
  study.exec(`DELETE FROM book_meta`);
  study.exec(`DELETE FROM study_topic_summaries`);

  const bibleBooks = new Map(
    bible.prepare(`SELECT id, testament FROM books`).all().map((r) => [r.id, r.testament])
  );

  const insertMeta = study.prepare(`
    INSERT INTO book_meta
      (book_id, author, testament, genre, setting, theme, origin, review_status, reviewed_by, reviewed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const approvedMeta = BOOK_META.filter((r) => SHIPPABLE.has(r.review_status));
  if (approvedMeta.length !== 66) {
    bible.close();
    study.close();
    throw new Error(
      `book_meta must ship 66 reviewed rows; found ${approvedMeta.length} with review_status approved/edited.`
    );
  }

  for (const row of approvedMeta) {
    const bibleTestament = bibleBooks.get(row.book_id);
    if (!bibleTestament) {
      bible.close();
      study.close();
      throw new Error(`book_meta book_id ${row.book_id} is not in bible.db books.`);
    }
    if (bibleTestament !== row.testament) {
      bible.close();
      study.close();
      throw new Error(
        `book_meta testament for book_id ${row.book_id} is ${row.testament}, bible.db has ${bibleTestament}.`
      );
    }
    insertMeta.run(
      row.book_id, row.author, row.testament, row.genre, row.setting, row.theme,
      row.origin, row.review_status, row.reviewed_by ?? null, row.reviewed_at ?? null
    );
  }

  const staging = openStagingDb(stagingPath ?? STAGING_PATH);
  const insertSummary = study.prepare(`
    INSERT INTO study_topic_summaries
      (topic_id, facet_id, summary, supporting_refs, origin, model, prompt_version,
       confidence, contested, review_status, reviewed_by, reviewed_at, edited_summary)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const topicExists = study.prepare(`SELECT id FROM study_topics WHERE id = ?`);
  const shippable = staging.prepare(`
    SELECT * FROM study_topic_summaries WHERE review_status IN ('approved', 'edited')
  `).all();

  for (const row of shippable) {
    if (!topicExists.get(row.topic_id)) continue;
    insertSummary.run(
      row.topic_id,
      row.facet_id,
      shippedText(row),
      row.supporting_refs,
      row.origin,
      row.model,
      row.prompt_version,
      row.confidence,
      row.contested,
      row.review_status,
      row.reviewed_by,
      row.reviewed_at,
      row.review_status === 'edited' ? row.edited_summary : null
    );
  }

  staging.close();
  bible.close();

  const bad = study.prepare(`
    SELECT COUNT(*) AS c FROM study_topic_summaries
    WHERE review_status NOT IN ('approved', 'edited')
  `).get().c;
  if (bad > 0) {
    study.close();
    throw new Error(`Nothing unreviewed ships: study.db has ${bad} summaries outside approved/edited.`);
  }

  const metaCount = study.prepare(`SELECT COUNT(*) AS c FROM book_meta`).get().c;
  const pendingMeta = study.prepare(`
    SELECT COUNT(*) AS c FROM book_meta WHERE review_status NOT IN ('approved', 'edited')
  `).get().c;
  if (metaCount !== 66 || pendingMeta > 0) {
    study.close();
    throw new Error(`book_meta must be 66 reviewed rows (got ${metaCount}, pending=${pendingMeta}).`);
  }

  const summaryCount = study.prepare(`SELECT COUNT(*) AS c FROM study_topic_summaries`).get().c;
  study.close();
  return { bookMeta: metaCount, summaries: summaryCount };
}
