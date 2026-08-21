/**
 * Measure the quality of Strong's word tagging in assets/bible/bible.db.
 * Run: node scripts/verify-strongs-coverage.mjs   (npm run verify:strongs)
 *
 * Read-only. Writes nothing, opens the database with { readonly: true }.
 *
 * ## Why this exists, and why the spot-checks are the point
 *
 * BSB shipped with scrambled tagging for a long time — Genesis 1:1 tags "God"
 * as H8064 ("heavens"), H430 (ʼĕlôhîym) has no rows at all — and **every one of
 * those 630,012 tags resolves to a real lexicon entry**. Foreign-key checks,
 * coverage percentages and row counts all pass on a completely broken build.
 *
 * So the load-bearing check here is §4: a hand-verified table of word→number
 * pairings that a human confirmed against a lexicon. Everything above it is
 * structural hygiene that catches a different, easier class of bug.
 *
 * The expectations are **per translation**, because translations choose
 * different English words for the same Greek. 1 Corinthians 13:4 is "patient"
 * and "love" in BSB but "suffereth long" and "charity" in the KJV. A shared
 * table would fail on wording and read as a tagging error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', 'assets', 'bible', 'bible.db');

/** Mirrors src/utils/sanitizeVerseWord.ts — a token it drops should never be stored. */
const ATTR_PREFIX = /^(?:style|sfm|level|class|id)\s*=/i;
const MARKER_CRUMB = /^(?:b|p|q|m|d|li|li1|li2|qr|pc|pmo|nb|cls|bili|ms|mr|r|sp)$/i;
function isCrumb(raw) {
  const w = String(raw ?? '').trim();
  if (!w) return true;
  if (/[<>]/.test(w) || ATTR_PREFIX.test(w) || /^=/.test(w)) return true;
  if (/\w+\s*=\s*["']/i.test(w) || /^\/[a-zA-Z0-9]*\/?>$/.test(w)) return true;
  return MARKER_CRUMB.test(w);
}

/**
 * Hand-verified pairings. Every entry was checked against the Strong's lexicon
 * by a human; do not add one you have not looked up. The word is matched
 * case-insensitively, and the number may sit on any token of a multi-word span.
 */
const SPOT_CHECKS = {
  BSB: {
    'John 3:16': [['loved', 'G25'], ['world', 'G2889'], ['eternal', 'G166']],
    'John 1:1': [['Word', 'G3056'], ['God', 'G2316']],
    'Genesis 1:1': [['beginning', 'H7225'], ['God', 'H430'], ['created', 'H1254']],
    'Psalm 23:1': [['LORD', 'H3068'], ['shepherd', 'H7462']],
    '1 Corinthians 13:4': [['patient', 'G3114'], ['kind', 'G5541']],
  },
  KJV: {
    'John 3:16': [['loved', 'G25'], ['world', 'G2889'], ['God', 'G2316']],
    'John 1:1': [['Word', 'G3056'], ['God', 'G2316']],
    'Genesis 1:1': [['beginning', 'H7225'], ['God', 'H430'], ['created', 'H1254']],
    // The KJV sets LORD as "Lord" inside <divineName>; 1 Cor 13 reads
    // "charity suffereth long", not "love is patient".
    'Psalm 23:1': [['Lord', 'H3068'], ['shepherd', 'H7462']],
    '1 Corinthians 13:4': [['Charity', 'G26'], ['suffereth', 'G3114'], ['kind', 'G5541']],
  },
};

const REFS = {
  'John 3:16': [43, 3, 16],
  'John 1:1': [43, 1, 1],
  'Genesis 1:1': [1, 1, 1],
  'Psalm 23:1': [19, 23, 1],
  '1 Corinthians 13:4': [46, 13, 4],
};

const pct = (n, d) => (d ? `${((100 * n) / d).toFixed(2)}%` : 'n/a');
const num = (n) => n.toLocaleString('en-US');

function main() {
  if (!fs.existsSync(dbPath)) {
    console.error(`bible.db not found at ${dbPath} — run npm run build:bible first.`);
    process.exit(1);
  }

  const db = new Database(dbPath, { readonly: true });
  let failures = 0;
  const fail = (msg) => {
    failures++;
    console.log(`  FAIL  ${msg}`);
  };

  // Which translations actually carry tags? Derived, not assumed — verse_words
  // has quietly held rows for more than one translation before.
  const translations = db
    .prepare(
      `SELECT v.translation t, COUNT(*) n
         FROM verse_words vw JOIN verses v ON v.id = vw.verse_id
        GROUP BY v.translation ORDER BY n DESC`
    )
    .all();

  console.log('='.repeat(72));
  console.log('STRONG\'S TAGGING COVERAGE');
  console.log('='.repeat(72));
  console.log(`\ntranslations present in verse_words: ${translations.map((r) => `${r.t} (${num(r.n)})`).join(', ')}`);
  console.log(`strongs lexicon entries: ${num(db.prepare('SELECT COUNT(*) c FROM strongs').get().c)}`);

  for (const { t: tr } of translations) {
    console.log(`\n${'-'.repeat(72)}\n${tr}\n${'-'.repeat(72)}`);

    const rows = db
      .prepare(
        `SELECT vw.word w, vw.strongs_number sn
           FROM verse_words vw JOIN verses v ON v.id = vw.verse_id
          WHERE v.translation = ?`
      )
      .all(tr);

    const tagged = rows.filter((r) => r.sn != null);
    console.log(`\n§1 volume`);
    console.log(`  tokens        ${num(rows.length)}`);
    console.log(`  tagged        ${num(tagged.length)}  (${pct(tagged.length, rows.length)})`);

    // §2 — structural hygiene. All of this passes on a scrambled build.
    console.log(`\n§2 hygiene`);
    const malformed = tagged.filter((r) => !/^[HG]\d+$/.test(r.sn));
    console.log(`  malformed numbers (not ^[HG]\\d+$)   ${num(malformed.length)}`);
    if (malformed.length) {
      console.log(`      e.g. ${[...new Set(malformed.map((r) => r.sn))].slice(0, 5).join(', ')}`);
      fail(`${tr}: ${num(malformed.length)} malformed Strong's numbers`);
    }

    const known = new Set(db.prepare('SELECT number FROM strongs').all().map((r) => r.number));
    const knownLower = new Set([...known].map((n) => n.toLowerCase()));
    const unresolvedExact = tagged.filter((r) => !known.has(r.sn));
    const unresolvedFold = tagged.filter((r) => !knownLower.has(String(r.sn).toLowerCase()));
    console.log(`  unresolved (exact)                  ${num(unresolvedExact.length)}`);
    console.log(`  unresolved (case-insensitive)       ${num(unresolvedFold.length)}`);
    if (unresolvedExact.length !== unresolvedFold.length) {
      fail(`${tr}: case normalization is broken — exact and folded counts differ`);
    }
    if (unresolvedFold.length) {
      console.log(`      e.g. ${[...new Set(unresolvedFold.map((r) => r.sn))].slice(0, 5).join(', ')}`);
      fail(`${tr}: ${num(unresolvedFold.length)} tags point at a missing lexicon entry`);
    }

    const punct = rows.filter((r) => !/[A-Za-z0-9]/.test(r.w));
    console.log(`  punctuation-only tokens             ${num(punct.length)}`);
    if (punct.length) {
      const top = {};
      for (const r of punct) top[r.w] = (top[r.w] ?? 0) + 1;
      const worst = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 4);
      console.log(`      e.g. ${worst.map(([w, c]) => `"${w}" ×${num(c)}`).join(', ')}`);
    }

    const crumbs = rows.filter((r) => isCrumb(r.w));
    console.log(`  markup crumbs (sanitizer would drop) ${num(crumbs.length)}`);

    console.log(`  distinct numbers used               ${num(new Set(tagged.map((r) => r.sn)).size)}`);

    // §3 — do the stored offsets actually index the words they claim?
    //
    // This replaced a "join the tokens and compare to verses.text" check, which
    // stopped meaning anything once verse_words became annotation rather than a
    // copy: punctuation deliberately has no row, so the join can no longer
    // reproduce the verse and the old number just drifted downward for a good
    // reason. Offsets are the invariant that matters now — every word must name
    // the exact span of verses.text it was taken from.
    const offsets = db
      .prepare(
        `SELECT COUNT(*) c FROM verse_words vw JOIN verses v ON v.id = vw.verse_id
          WHERE v.translation = ? AND vw.char_start IS NOT NULL
            AND SUBSTR(v.text, vw.char_start + 1, vw.char_end - vw.char_start) <> vw.word`
      )
      .get(tr).c;
    const missing = db
      .prepare(
        `SELECT COUNT(*) c FROM verse_words vw JOIN verses v ON v.id = vw.verse_id
          WHERE v.translation = ? AND vw.char_start IS NULL`
      )
      .get(tr).c;
    const withWords = db
      .prepare(
        `SELECT COUNT(*) c FROM verses v WHERE v.translation = ?
            AND EXISTS (SELECT 1 FROM verse_words w WHERE w.verse_id = v.id)`
      )
      .get(tr).c;
    console.log(`
§3 offset integrity`);
    console.log(`  verses with words                   ${num(withWords)}`);
    console.log(`  words missing offsets               ${num(missing)}`);
    console.log(`  offsets not matching their word     ${num(offsets)}`);
    if (offsets) fail(`${tr}: ${num(offsets)} words do not index their own text`);

    // §4 — the check that actually catches scrambled tags.
    console.log(`\n§4 spot-checks  (hand-verified pairings)`);
    const checks = SPOT_CHECKS[tr];
    if (!checks) {
      console.log(`  no expectations defined for ${tr} — add them before trusting this translation`);
      continue;
    }
    for (const [label, pairs] of Object.entries(checks)) {
      const [book, chapter, verse] = REFS[label];
      const row = db
        .prepare('SELECT id FROM verses WHERE translation=? AND book_id=? AND chapter=? AND verse=?')
        .get(tr, book, chapter, verse);
      if (!row) {
        fail(`${tr} ${label}: verse missing`);
        continue;
      }
      const toks = db
        .prepare('SELECT word, strongs_number FROM verse_words WHERE verse_id=? ORDER BY position')
        .all(row.id);
      // A word may appear several times; accept the tag on any occurrence.
      const seen = new Map();
      for (const t of toks) {
        const k = t.word.toLowerCase().replace(/[^a-z]/g, '');
        if (!seen.has(k)) seen.set(k, new Set());
        seen.get(k).add(t.strongs_number);
      }
      console.log(`  ${label}`);
      for (const [word, want] of pairs) {
        const got = seen.get(word.toLowerCase().replace(/[^a-z]/g, ''));
        if (got && got.has(want)) {
          console.log(`    PASS  ${word.padEnd(11)} ${want}`);
        } else {
          const shown = got ? [...got].map((g) => g ?? 'untagged').join('/') : 'word not found';
          console.log(`    FAIL  ${word.padEnd(11)} want ${want}, got ${shown}`);
          failures++;
        }
      }
    }
  }

  console.log(`\n${'='.repeat(72)}`);
  if (failures) {
    console.log(`${failures} check(s) FAILED`);
    process.exitCode = 1;
  } else {
    console.log('all checks passed');
  }
  db.close();
}

main();
