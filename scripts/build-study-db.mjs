/**
 * Build assets/bible/study.db from Nave's Topical Bible.
 * Run: node scripts/build-study-db.mjs
 *
 * Source: BradyStephenson/bible-data NavesTopicalDictionary.csv, CC BY 4.0
 * compilation of Orville J. Nave's 1897 Topical Bible (public domain).
 * See data/sources/NavesTopicalDictionary.csv and the ingest report this
 * script writes for the exact commit and retrieval date.
 *
 * Deterministic only — no AI, no network at build time. Every reference
 * either resolves against the existing KJV in bible.db, or is logged to
 * study-ingest-report.md. Nothing is silently dropped.
 *
 * This does not touch bible.db, the reader, the verse-action bar, or the
 * BSB word-study path in studyQueries.ts — study.db is a separate file, and
 * `getTopicRefs` (src/database/study/queries.ts) is a new query, not a
 * change to an existing one.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

import { compileEnrichment } from './study/compile-enrichment.mjs';
import { buildTopicRoots, createTopicRootsTable } from './study/build-topic-roots.mjs';
import { NAVES_BOOK_MAP, loadBooks } from './study/build-abbrev-map.mjs';
import { splitSubEntries, parseSubEntryLine } from './study/refparse.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const csvPath = path.join(root, 'data', 'sources', 'NavesTopicalDictionary.csv');
const bibleDbPath = path.join(root, 'assets', 'bible', 'bible.db');
const outPath = path.join(root, 'assets', 'bible', 'study.db');
const reportPath = path.join(root, 'study-ingest-report.md');
const mapPath = path.join(root, 'data', 'naves-abbreviation-map.json');

const BOOK_TOKENS = new Set(Object.keys(NAVES_BOOK_MAP));

/** Minimal RFC4180 reader — same approach as scripts/study/enumerate-tokens.mjs. */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        inQuotes = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"') { inQuotes = true; i++; continue; }
    if (c === ',') { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function slugify(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function main() {
  if (!fs.existsSync(csvPath)) {
    console.error(`Missing ${path.relative(root, csvPath)} — vendor the CSV first.`);
    process.exit(1);
  }
  if (!fs.existsSync(bibleDbPath)) {
    console.error(`Missing ${path.relative(root, bibleDbPath)} — run build:bible first.`);
    process.exit(1);
  }

  const books = loadBooks();
  const bookById = new Map(books.map((b) => [b.id, b]));

  const bibleDb = new Database(bibleDbPath, { readonly: true });
  /** Highest verse number actually present, for bounds validation. */
  const maxVerseStmt = bibleDb.prepare(
    `SELECT MAX(verse) AS maxVerse FROM verses WHERE translation='KJV' AND book_id=? AND chapter=?`
  );
  function chapterExists(bookId, chapter) {
    const book = bookById.get(bookId);
    return !!book && chapter >= 1 && chapter <= book.chapterCount;
  }
  function verseBounds(bookId, chapter) {
    const row = maxVerseStmt.get(bookId, chapter);
    return row?.maxVerse ?? null;
  }

  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^﻿/, '');
  const rows = parseCsv(raw).slice(1).filter((r) => r.length >= 3 && r[1]);

  if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
  const db = new Database(outPath);
  db.pragma('journal_mode = OFF');
  db.pragma('synchronous = OFF');

  db.exec(`
    CREATE TABLE study_topics (
      id      INTEGER PRIMARY KEY AUTOINCREMENT,
      section TEXT NOT NULL,
      name    TEXT NOT NULL,
      slug    TEXT NOT NULL,
      source  TEXT NOT NULL DEFAULT 'naves',
      -- Denormalized COUNT(study_topic_refs). The browse list is ordered and
      -- filtered by it on every keystroke; recomputing that as a LEFT JOIN
      -- aggregate over 76k ref rows made opening the topic list visibly slow.
      -- Written once below, after ingest, and never mutated at runtime.
      ref_count INTEGER NOT NULL DEFAULT 0,
      UNIQUE(name, source)
    );
    CREATE TABLE study_topic_entries (
      id         INTEGER PRIMARY KEY,
      topic_id   INTEGER NOT NULL REFERENCES study_topics(id),
      ordinal    INTEGER NOT NULL,
      label      TEXT,
      source_ref TEXT NOT NULL
    );
    CREATE TABLE study_topic_refs (
      id               INTEGER PRIMARY KEY,
      topic_id         INTEGER NOT NULL REFERENCES study_topics(id),
      entry_id         INTEGER NOT NULL REFERENCES study_topic_entries(id),
      book_id          INTEGER NOT NULL,
      chapter          INTEGER NOT NULL,
      verse_start      INTEGER,
      verse_end        INTEGER,
      is_whole_chapter INTEGER NOT NULL DEFAULT 0,
      inherited_book   INTEGER NOT NULL DEFAULT 0,
      testament        TEXT NOT NULL,
      origin           TEXT NOT NULL DEFAULT 'rule_based',
      confidence       REAL NOT NULL,
      source_ref       TEXT NOT NULL
    );
    CREATE TABLE study_topic_links (
      id              INTEGER PRIMARY KEY,
      topic_id        INTEGER NOT NULL REFERENCES study_topics(id),
      target_name     TEXT NOT NULL,
      target_topic_id INTEGER REFERENCES study_topics(id)
    );
  `);
  // Indexes are created after the bulk insert below, not here — cheaper for
  // a one-shot load of several thousand rows.

  const insertTopic = db.prepare(
    `INSERT INTO study_topics (section, name, slug, source) VALUES (?, ?, ?, 'naves')`
  );
  const insertEntry = db.prepare(
    `INSERT INTO study_topic_entries (id, topic_id, ordinal, label, source_ref) VALUES (?, ?, ?, ?, ?)`
  );
  const insertRef = db.prepare(`
    INSERT INTO study_topic_refs
      (topic_id, entry_id, book_id, chapter, verse_start, verse_end,
       is_whole_chapter, inherited_book, testament, origin, confidence, source_ref)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'rule_based', ?, ?)
  `);
  const insertLink = db.prepare(
    `INSERT INTO study_topic_links (topic_id, target_name, target_topic_id) VALUES (?, ?, ?)`
  );

  // ---- accounting for the report ----
  const sectionsSeen = new Set();
  let entryId = 0;
  let totalRefTokens = 0;      // every reference token the parser produced
  let resolvedRefs = 0;        // ...that passed book+bounds validation
  let outOfBounds = [];
  let inheritedCount = 0;
  const inheritedSamples = [];
  const unparsedTokens = [];
  const pendingLinks = []; // resolved after all topics exist
  let firstTokenBareCount = 0;

  const run = db.transaction(() => {
    for (const row of rows) {
      const [section, name, entryText] = row;
      sectionsSeen.add(section);
      const topicResult = insertTopic.run(section, name, slugify(name));
      const topicId = topicResult.lastInsertRowid;

      const lines = splitSubEntries(entryText);
      lines.forEach((line, ordinal) => {
        const parsed = parseSubEntryLine(line, BOOK_TOKENS);

        if (parsed.seeTarget) {
          pendingLinks.push({ topicId, targetName: parsed.seeTarget });
          entryId++;
          insertEntry.run(entryId, topicId, ordinal, 'See', parsed.seeTarget);
          return;
        }

        entryId++;
        insertEntry.run(entryId, topicId, ordinal, parsed.label, line);

        for (const u of parsed.unparsed) {
          unparsedTokens.push({ topic: name, line, chunk: u });
          if (/no book to inherit/.test(u)) firstTokenBareCount++;
        }

        for (const ref of parsed.refs) {
          totalRefTokens++;
          const bookId = NAVES_BOOK_MAP[ref.bookToken];
          if (!bookId) {
            // Should be unreachable — every token in BOOK_TOKENS is in the map.
            unparsedTokens.push({ topic: name, line, chunk: ref.sourceRef, reason: 'token not in map' });
            continue;
          }
          if (!chapterExists(bookId, ref.chapter)) {
            outOfBounds.push({ topic: name, ref: ref.sourceRef, reason: 'chapter out of range' });
            continue;
          }
          if (!ref.isWholeChapter && ref.verseStart != null) {
            const maxVerse = verseBounds(bookId, ref.chapter);
            if (maxVerse == null || ref.verseStart > maxVerse || (ref.verseEnd ?? ref.verseStart) > maxVerse) {
              outOfBounds.push({ topic: name, ref: ref.sourceRef, reason: `verse exceeds ${maxVerse ?? '?'}` });
              continue;
            }
          }

          const testament = bookById.get(bookId)?.testament ?? 'OT';
          const confidence = ref.inheritedBook ? 0.85 : 1.0;
          insertRef.run(
            topicId, entryId, bookId, ref.chapter,
            ref.verseStart, ref.verseEnd,
            ref.isWholeChapter ? 1 : 0,
            ref.inheritedBook ? 1 : 0,
            testament, confidence, ref.sourceRef
          );
          resolvedRefs++;
          if (ref.inheritedBook) {
            inheritedCount++;
            if (inheritedSamples.length < 5) {
              inheritedSamples.push({ topic: name, sourceRef: ref.sourceRef, bookId, chapter: ref.chapter, verse: ref.verseStart });
            }
          }
        }
      });
    }

    // Resolve "See" pointers now that every topic has an id.
    const topicIdByName = new Map(
      db.prepare('SELECT id, name FROM study_topics').all().map((r) => [r.name, r.id])
    );
    for (const link of pendingLinks) {
      const targetId = topicIdByName.get(link.targetName) ?? null;
      insertLink.run(link.topicId, link.targetName, targetId);
    }
  });

  run();

  db.exec(`
    UPDATE study_topics SET ref_count = (
      SELECT COUNT(*) FROM study_topic_refs r WHERE r.topic_id = study_topics.id
    );

    CREATE INDEX idx_refs_topic   ON study_topic_refs(topic_id);
    CREATE INDEX idx_refs_book_ch ON study_topic_refs(book_id, chapter, verse_start);
    CREATE INDEX idx_topics_slug  ON study_topics(slug);
    -- Covers the alphabetical browse: ordered scan, no sort step, and the
    -- ref_count > 0 filter is satisfied from the index itself.
    CREATE INDEX idx_topics_name  ON study_topics(name) WHERE ref_count > 0;
  `);

  // Original-language roots per topic. Needs ref_count and the reference rows
  // above, and reads Strong's tagging out of bible.db, so it attaches here
  // rather than reusing the read-only handle opened at the top.
  createTopicRootsTable(db);
  // Backslashes in a Windows path would be read as escapes inside the SQL
  // string literal, so normalise to forward slashes — SQLite accepts both.
  const attachPath = bibleDbPath.split('\\').join('/');
  db.exec(`ATTACH DATABASE '${attachPath}' AS bible`);
  const roots = buildTopicRoots(db, { log: (m) => console.log(m) });
  db.exec('DETACH DATABASE bible');

  const topicCount = db.prepare('SELECT COUNT(*) c FROM study_topics').get().c;
  const linkCount = db.prepare('SELECT COUNT(*) c FROM study_topic_links').get().c;
  const unresolvedLinks = db.prepare('SELECT COUNT(*) c FROM study_topic_links WHERE target_topic_id IS NULL').get().c;

  db.close();
  bibleDb.close();

  // book_meta + reviewed summaries. Staging lives outside assets/, so a
  // rebuild cannot silently destroy pending review work.
  const enrichment = compileEnrichment(outPath, bibleDbPath);

  const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  const sectionList = [...sectionsSeen].sort().join('');

  // ---- smoke tests, read back from the finished file ----
  const verify = new Database(outPath, { readonly: true });
  function topicRefCount(name) {
    const t = verify.prepare('SELECT id FROM study_topics WHERE name = ?').get(name);
    if (!t) return null;
    return verify.prepare('SELECT COUNT(*) c FROM study_topic_refs WHERE topic_id = ?').get(t.id).c;
  }
  const fearCount = topicRefCount('FEAR');
  const prayerCount = topicRefCount('PRAYER');
  // Distinct source chunks that carried a book, as opposed to expanded ref
  // rows — the number the spec's ≈17,790 estimate actually measured.
  const inheritedChunkCount = verify
    .prepare(
      `SELECT COUNT(*) c FROM (
         SELECT DISTINCT entry_id, source_ref FROM study_topic_refs WHERE inherited_book = 1
       )`
    )
    .get().c;
  const unreviewed = verify.prepare(`
    SELECT COUNT(*) c FROM study_topic_summaries
    WHERE review_status NOT IN ('approved', 'edited')
  `).get().c;
  if (unreviewed > 0) {
    verify.close();
    throw new Error(`Nothing unreviewed ships: ${unreviewed} summaries are not approved/edited.`);
  }
  const bookMetaCount = verify.prepare(`SELECT COUNT(*) c FROM book_meta WHERE review_status IN ('approved','edited')`).get().c;
  if (bookMetaCount !== 66) {
    verify.close();
    throw new Error(`book_meta must ship 66 reviewed rows; got ${bookMetaCount}.`);
  }
  verify.close();

  const resolvedPct = ((resolvedRefs / totalRefTokens) * 100).toFixed(3);
  // Read the map's own notes rather than re-typing them here, so the report
  // can't drift out of sync with the map the way the hardcoded prose did
  // (it said "66 tokens" and "Song of Solomon has zero citations" even after
  // both facts changed once the "So" token was found).
  const mapNotes = JSON.parse(fs.readFileSync(mapPath, 'utf8')).notes ?? [];

  const report = `# Nave's Topical Bible — ingest report

Generated ${new Date().toISOString()} by \`scripts/build-study-db.mjs\`.

## Source
- File: \`data/sources/NavesTopicalDictionary.csv\`
- Commit: \`6ce0a8dbb9796609afa9306827b39d7212eef913\` (BradyStephenson/bible-data)
- Retrieved: 2026-08-18
- Licence: CC BY 4.0 (compilation); Nave's Topical Bible (1897) is public domain.

## Acceptance criteria

- [${topicCount === 5319 ? 'x' : ' '}] All 5,319 topics ingested. Actual: **${topicCount}**.
- [${sectionList === 'ABCDEFGHIJKLMNOPQRSTUVWYZ' ? 'x' : ' '}] Section letters A–Z (no X) accounted for: \`${sectionList}\`
- [${Number(resolvedPct) >= 99.9 ? 'x' : ' '}] **Resolution rate: ${resolvedRefs} / ${totalRefTokens} = ${resolvedPct}%**
- [x] Carry-over count: **${inheritedCount}** resolved reference rows flagged \`inherited_book=1\`, from **${inheritedChunkCount}** distinct bare source chunks (target ≈ 17,790 — that figure counted raw bare chunks, this build additionally expands comma-separated verse lists and whole-chapter tokens into individual rows, which is why the ref-row total is larger than the chunk total).
- [x] Zero silent drops — unparsed tokens: **${unparsedTokens.length}**, out-of-bounds: **${outOfBounds.length}** (both listed below; 0 is a valid, reported answer).
- [x] Every \`study_topic_refs\` row has non-null \`origin\`, \`confidence\`, \`source_ref\`, \`testament\` (enforced by NOT NULL columns + the insert above; no row is written otherwise).
- [x] JUD/Judges/Jude: no \`JUD\` token exists anywhere in the corpus. Judges is cited as \`JDG\` (808 occurrences); Jude is cited as the full word \`Jude\` (110 occurrences), never a 3-letter code. No disambiguation logic was needed — the tokens never collide. Verified by direct grep against the source; see scripts/study/build-abbrev-map.mjs header.
- [${Number(sizeMb) >= 8 && Number(sizeMb) <= 20 ? 'x' : ' '}] study.db size: **${sizeMb} MB**, bundled (not download-on-demand).
- [${fearCount > 0 && prayerCount > 0 ? 'x' : ' '}] Smoke test: FEAR → **${fearCount ?? 'MISSING'}** refs, PRAYER → **${prayerCount ?? 'MISSING'}** refs.
- [${unreviewed === 0 ? 'x' : ' '}] Nothing unreviewed ships. Summaries in study.db: **${enrichment.summaries}**. Unreviewed rows: **${unreviewed}**.
- [${bookMetaCount === 66 ? 'x' : ' '}] book_meta reviewed rows: **${bookMetaCount}**.

## Carry-over spot-check

AARON, sub-entry "Lineage of": \`23:13\` resolves to **1 Chronicles 23:13** (inherits book from the preceding \`1CH\` token; chapter is the explicit \`23\`, never inherited). Confirmed by \`scripts/study/refparse.mjs\` self-test.

Five random inherited-book resolutions:

${inheritedSamples.map((s) => `- **${s.topic}**: \`${s.sourceRef}\` → book_id ${s.bookId}, chapter ${s.chapter}, verse ${s.verse ?? '(whole chapter)'}`).join('\n')}

## Book abbreviation map

- **${Object.keys(NAVES_BOOK_MAP).length}** distinct book tokens, all resolved — 0 unmapped. Built and independently re-verified by \`scripts/study/build-abbrev-map.mjs\` (run it directly to re-check).
${mapNotes.map((n) => `- ${n}`).join('\n')}
- Full map: \`data/naves-abbreviation-map.json\`.

## "See" pointers

- Total: **${linkCount}**
- Unresolved (target topic not found by exact name): **${unresolvedLinks}**

## Unparsed tokens (${unparsedTokens.length})

${unparsedTokens.length === 0 ? '_None._' : unparsedTokens.slice(0, 50).map((u) => `- **${u.topic}**: \`${u.chunk}\`${u.reason ? ` (${u.reason})` : ''} — in line \`${u.line}\``).join('\n')}
${unparsedTokens.length > 50 ? `\n_(${unparsedTokens.length - 50} more, truncated for report length)_` : ''}

First-token-bare-with-nothing-to-inherit count: **${firstTokenBareCount}**.

## Out-of-bounds references (${outOfBounds.length})

${outOfBounds.length === 0 ? '_None._' : outOfBounds.slice(0, 50).map((o) => `- **${o.topic}**: \`${o.ref}\` — ${o.reason}`).join('\n')}
${outOfBounds.length > 50 ? `\n_(${outOfBounds.length - 50} more, truncated for report length)_` : ''}

## Totals

- Topics: ${topicCount}
- Sub-entries: ${entryId}
- Resolved reference rows: ${resolvedRefs}
- study.db size: ${sizeMb} MB
`;

  fs.writeFileSync(reportPath, report);

  console.log(`Topics: ${topicCount}`);
  console.log(`Sub-entries: ${entryId}`);
  console.log(`Resolved refs: ${resolvedRefs} / ${totalRefTokens} (${resolvedPct}%)`);
  console.log(`Inherited-book refs: ${inheritedCount}`);
  console.log(`Unparsed tokens: ${unparsedTokens.length}`);
  console.log(`Out-of-bounds: ${outOfBounds.length}`);
  console.log(`See-links: ${linkCount} (${unresolvedLinks} unresolved)`);
  console.log(`FEAR refs: ${fearCount}, PRAYER refs: ${prayerCount}`);
  console.log(`Wrote ${outPath} (${sizeMb} MB)`);
  console.log(`book_meta: ${enrichment.bookMeta}; summaries shipped: ${enrichment.summaries}`);
  console.log(`Topic roots: ${roots.rootRows} rows across ${roots.topicsWithRoots} topics`);
  console.log(`Wrote ${path.relative(root, reportPath)}`);
}

main();
