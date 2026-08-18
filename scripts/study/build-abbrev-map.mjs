import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Build and verify the Nave's-token -> KJV book-id map.
 *
 * Per spec: built by enumerating every token that actually appears in the
 * corpus and resolving each one against `bible.db`'s book list, never typed
 * from memory. Run once; writes `data/naves-abbreviation-map.json`, which
 * `build-study-db.mjs` reads rather than re-deriving.
 *
 * Findings from enumeration (see scripts/study/enumerate-tokens.mjs):
 *   - 65 distinct book tokens appear, matching every book except Song of
 *     Solomon, which has zero direct citations anywhere in this corpus.
 *   - Jude is written out as the full word "Jude" (mixed case), not a
 *     3-letter code like every other book — Nave's own convention, since
 *     "JUD" never appears and would otherwise collide with Judges ("JDG").
 *     No disambiguation logic is needed: the tokens don't overlap.
 */

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const csvPath = path.join(root, 'data', 'sources', 'NavesTopicalDictionary.csv');
const outPath = path.join(root, 'data', 'naves-abbreviation-map.json');

// Same canonical list build-bible-db.mjs uses: [id, name, abbrev, testament, chapterCount].
const BOOKS = [
  [1, 'Genesis', 'Gen', 'OT', 50], [2, 'Exodus', 'Exod', 'OT', 40],
  [3, 'Leviticus', 'Lev', 'OT', 27], [4, 'Numbers', 'Num', 'OT', 36],
  [5, 'Deuteronomy', 'Deut', 'OT', 34], [6, 'Joshua', 'Josh', 'OT', 24],
  [7, 'Judges', 'Judg', 'OT', 21], [8, 'Ruth', 'Ruth', 'OT', 4],
  [9, '1 Samuel', '1Sam', 'OT', 31], [10, '2 Samuel', '2Sam', 'OT', 24],
  [11, '1 Kings', '1Kgs', 'OT', 22], [12, '2 Kings', '2Kgs', 'OT', 25],
  [13, '1 Chronicles', '1Chr', 'OT', 29], [14, '2 Chronicles', '2Chr', 'OT', 36],
  [15, 'Ezra', 'Ezra', 'OT', 10], [16, 'Nehemiah', 'Neh', 'OT', 13],
  [17, 'Esther', 'Esth', 'OT', 10], [18, 'Job', 'Job', 'OT', 42],
  [19, 'Psalms', 'Ps', 'OT', 150], [20, 'Proverbs', 'Prov', 'OT', 31],
  [21, 'Ecclesiastes', 'Eccl', 'OT', 12], [22, 'Song of Solomon', 'Song', 'OT', 8],
  [23, 'Isaiah', 'Isa', 'OT', 66], [24, 'Jeremiah', 'Jer', 'OT', 52],
  [25, 'Lamentations', 'Lam', 'OT', 5], [26, 'Ezekiel', 'Ezek', 'OT', 48],
  [27, 'Daniel', 'Dan', 'OT', 12], [28, 'Hosea', 'Hos', 'OT', 14],
  [29, 'Joel', 'Joel', 'OT', 3], [30, 'Amos', 'Amos', 'OT', 9],
  [31, 'Obadiah', 'Obad', 'OT', 1], [32, 'Jonah', 'Jonah', 'OT', 4],
  [33, 'Micah', 'Mic', 'OT', 7], [34, 'Nahum', 'Nah', 'OT', 3],
  [35, 'Habakkuk', 'Hab', 'OT', 3], [36, 'Zephaniah', 'Zeph', 'OT', 3],
  [37, 'Haggai', 'Hag', 'OT', 2], [38, 'Zechariah', 'Zech', 'OT', 14],
  [39, 'Malachi', 'Mal', 'OT', 4], [40, 'Matthew', 'Matt', 'NT', 28],
  [41, 'Mark', 'Mark', 'NT', 16], [42, 'Luke', 'Luke', 'NT', 24],
  [43, 'John', 'John', 'NT', 21], [44, 'Acts', 'Acts', 'NT', 28],
  [45, 'Romans', 'Rom', 'NT', 16], [46, '1 Corinthians', '1Cor', 'NT', 16],
  [47, '2 Corinthians', '2Cor', 'NT', 13], [48, 'Galatians', 'Gal', 'NT', 6],
  [49, 'Ephesians', 'Eph', 'NT', 6], [50, 'Philippians', 'Phil', 'NT', 4],
  [51, 'Colossians', 'Col', 'NT', 4], [52, '1 Thessalonians', '1Thess', 'NT', 5],
  [53, '2 Thessalonians', '2Thess', 'NT', 3], [54, '1 Timothy', '1Tim', 'NT', 6],
  [55, '2 Timothy', '2Tim', 'NT', 4], [56, 'Titus', 'Titus', 'NT', 3],
  [57, 'Philemon', 'Phlm', 'NT', 1], [58, 'Hebrews', 'Heb', 'NT', 13],
  [59, 'James', 'Jas', 'NT', 5], [60, '1 Peter', '1Pet', 'NT', 5],
  [61, '2 Peter', '2Pet', 'NT', 3], [62, '1 John', '1John', 'NT', 5],
  [63, '2 John', '2John', 'NT', 1], [64, '3 John', '3John', 'NT', 1],
  [65, 'Jude', 'Jude', 'NT', 1], [66, 'Revelation', 'Rev', 'NT', 22],
];

export function loadBooks() {
  return BOOKS.map(([id, name, abbrev, testament, chapterCount]) => ({
    id, name, abbrev, testament, chapterCount,
  }));
}

/**
 * The verified Nave's token -> book id map.
 *
 * Every entry below was checked against a real occurrence in the CSV during
 * enumeration (scripts/study/enumerate-tokens.mjs) — none are guessed.
 * "Jude" is included as a full word, not a 3-letter code; see file header.
 */
export const NAVES_BOOK_MAP = {
  GEN: 1, EXO: 2, LEV: 3, NUM: 4, DEU: 5, JOS: 6, JDG: 7, RUT: 8,
  '1SA': 9, '2SA': 10, '1KI': 11, '2KI': 12, '1CH': 13, '2CH': 14,
  EZR: 15, NEH: 16, EST: 17, JOB: 18, PSA: 19, PRO: 20, ECC: 21,
  // No SNG mapping: Song of Solomon has zero book-prefixed citations anywhere
  // in this corpus, verified by enumeration. Not a gap in the map — a gap in
  // the source data. Logged, not guessed around.
  // Mixed case, like Jude — missed on the first enumeration pass because
  // that pass required all-caps tokens. 102 real citations, verified: no
  // lowercase "so" ever precedes a digit anywhere in the corpus, so there is
  // no risk of colliding with the ordinary English word.
  So: 22,
  ISA: 23, JER: 24, LAM: 25, EZK: 26, DAN: 27, HOS: 28, JOL: 29, AMO: 30,
  OBA: 31, JON: 32, MIC: 33, NAM: 34, HAB: 35, ZEP: 36, HAG: 37, ZEC: 38,
  MAL: 39, MAT: 40, MRK: 41, LUK: 42, JHN: 43, ACT: 44, ROM: 45, '1CO': 46,
  '2CO': 47, GAL: 48, EPH: 49, PHP: 50, COL: 51, '1TH': 52, '2TH': 53,
  '1TI': 54, '2TI': 55, TIT: 56, PHM: 57, HEB: 58, JAS: 59, '1PE': 60,
  '2PE': 61, '1JN': 62, '2JN': 63, '3JN': 64,
  // Rare variant, one occurrence ("LIBERALITY" entry: "1JHN 3:17,18") — the
  // seed map named it explicitly, and it checks out against the source.
  '1JHN': 62,
  // Full word, not an abbreviation — Nave's own convention. See file header:
  // "JUD" never occurs, so there is no collision with Judges ("JDG").
  Jude: 65,
  REV: 66,
};

function main() {
  const raw = fs.readFileSync(csvPath, 'utf8').replace(/^﻿/, '');
  const books = loadBooks();
  const byId = new Map(books.map((b) => [b.id, b]));

  // Re-derive the token list independently of the hardcoded map above, so a
  // stale map can't silently pass its own check.
  // All-caps books, plus the two confirmed mixed-case exceptions (Jude, So).
  // An exhaustive scan for every Title-Case word before a digit turned up
  // hundreds of person/place names (David, Saul, Judah…) each preceding an
  // unrelated number — Jude and So are the only two that are actually book
  // citations, verified individually against the source text.
  const tokenRe = /\b([1-3]?[A-Z]{2,5})\s+\d|(?<![A-Za-z])(Jude|So)\s+\d/g;
  const seen = new Map();
  let m;
  tokenRe.lastIndex = 0;
  while ((m = tokenRe.exec(raw))) {
    const tok = m[1] ?? m[2];
    seen.set(tok, (seen.get(tok) ?? 0) + 1);
  }

  // Known non-book noise the deliberately over-matching enumeration regex
  // also picks up. Two distinct shapes, both confirmed by hand against the
  // source text — neither implies a problem with the real parser, which
  // tokenizes the reference grammar directly rather than scanning loosely:
  //   1. A word immediately before a digit-prefixed book abbreviation, e.g.
  //      "Also called GEZER 2SA 5:25" — the regex reads "GEZER" + the
  //      leading "2" of "2SA" as if GEZER were a token with a chapter.
  //   2. Ordinary words that happen to precede an unrelated number.
  const NOISE = new Set([
    'GOD', 'OF', 'HOUSE', 'LORD', 'IN', 'TO', 'DAVID', 'REHOB', 'TRUTH',
    'SACAR', 'ELIAM', 'AHIAH', 'FALSE', 'JEHU', 'CALEB', 'TABOR', 'ELIEL',
    'ACHSA', 'UR', 'IRA', 'ASHAN', 'JAKAN',
    'ALIAH', 'ALIAN', 'ORNAN', 'OBED', 'SHUA', 'BERED', 'BOSOR', 'BIREI',
    'SHAW', 'JESUS', 'PAUL', 'JOASH', 'DODAI', 'HEBER', 'AHOAH', 'AHER',
    'ELIHU', 'ELIAB', 'ENOSH', 'GEZER', 'II', 'WORDS', 'JORAM', 'HELED',
    'HELEB', 'HOMAM', 'HURAI', 'SHUAH', 'EVIL', 'GOOD', 'MAN', 'JARIB',
    'ETHAN', 'ZION', 'JUDAH', 'ITHRA', 'JOHN', 'ZABAD', 'LIBNI', 'BAAL',
    'JESSE', 'PIETY', 'SEERS', 'RAMAH', 'OIL', 'LEPER', 'RAPHA', 'SHETH',
    'SHEMA', 'SHEPI', 'BREAD', 'SAPH', 'ZOBA', 'TAREA', 'TOB',
  ]);

  const unresolved = [];
  let totalRefs = 0;
  for (const [tok, count] of seen.entries()) {
    if (NOISE.has(tok)) continue;
    totalRefs += count;
    if (!(tok in NAVES_BOOK_MAP)) {
      unresolved.push({ token: tok, count });
    }
  }

  console.log(`Tokens found (excluding known noise): ${seen.size - NOISE.size}`);
  console.log(`Mapped tokens: ${Object.keys(NAVES_BOOK_MAP).length}`);
  console.log(`Total book-prefixed reference occurrences: ${totalRefs}`);

  if (unresolved.length) {
    console.error('\nUNRESOLVED TOKENS — map is incomplete:');
    for (const u of unresolved) console.error(`  ${u.token}  (${u.count} occurrences)`);
    process.exitCode = 1;
    return;
  }

  // Bounds sanity: every mapped id must be a real book.
  for (const [tok, id] of Object.entries(NAVES_BOOK_MAP)) {
    if (!byId.has(id)) {
      console.error(`Map entry ${tok} -> ${id} does not match any known book id.`);
      process.exitCode = 1;
      return;
    }
  }

  const output = {
    generatedAt: new Date().toISOString(),
    sourceCommit: '6ce0a8dbb9796609afa9306827b39d7212eef913',
    sourceRetrievedAt: '2026-08-18',
    notes: [
      'Song of Solomon is cited as "So" (mixed case, 102 occurrences) — missed on the first enumeration pass, which required all-caps tokens. Corrected before this map was finalized.',
      'Jude is cited as the full word "Jude", not a 3-letter code; no collision with Judges ("JDG") — the token "JUD" never occurs.',
    ],
    map: NAVES_BOOK_MAP,
  };
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2));
  console.log(`\nWrote ${path.relative(root, outPath)}`);
  console.log('All tokens resolved. Map verified.');
}

// This module is also imported by build-study-db.mjs purely for the two
// exports above (`loadBooks`, `NAVES_BOOK_MAP`) — the enumeration/verify/write
// side effect below must run only when the file is executed directly.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
