/**
 * Build assets/bible/bible.db from public-domain sources.
 * Run: node scripts/build-bible-db.mjs
 *
 * Sources:
 * - WEB: getbible.net distribution (public domain)
 * - WEBBE: open-bibles eng-gb-webbe.usfx.xml (public domain)
 * - BSB: open-bibles eng-bsb.usfx.xml (public domain)
 * - ASV: open-bibles eng-asv.zefania.xml (public domain)
 * - KJV: thiagobodruk/bible en_kjv.json (public domain)
 * - Strong's: Open Scriptures dictionaries (CC-BY-SA)
 * - Cross-refs: curated OpenBible-style votes for popular passages
 *
 * Copyrighted translations (CSB, ESV, NIV, …) are intentionally excluded.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const bibleDir = path.join(root, 'assets', 'bible');
const sourceDir = path.join(root, 'raw', 'bible');
const outPath = path.join(bibleDir, 'bible.db');

const BOOKS = [
  [1, 'Genesis', 'Gen', 'OT', 50],
  [2, 'Exodus', 'Exod', 'OT', 40],
  [3, 'Leviticus', 'Lev', 'OT', 27],
  [4, 'Numbers', 'Num', 'OT', 36],
  [5, 'Deuteronomy', 'Deut', 'OT', 34],
  [6, 'Joshua', 'Josh', 'OT', 24],
  [7, 'Judges', 'Judg', 'OT', 21],
  [8, 'Ruth', 'Ruth', 'OT', 4],
  [9, '1 Samuel', '1Sam', 'OT', 31],
  [10, '2 Samuel', '2Sam', 'OT', 24],
  [11, '1 Kings', '1Kgs', 'OT', 22],
  [12, '2 Kings', '2Kgs', 'OT', 25],
  [13, '1 Chronicles', '1Chr', 'OT', 29],
  [14, '2 Chronicles', '2Chr', 'OT', 36],
  [15, 'Ezra', 'Ezra', 'OT', 10],
  [16, 'Nehemiah', 'Neh', 'OT', 13],
  [17, 'Esther', 'Esth', 'OT', 10],
  [18, 'Job', 'Job', 'OT', 42],
  [19, 'Psalms', 'Ps', 'OT', 150],
  [20, 'Proverbs', 'Prov', 'OT', 31],
  [21, 'Ecclesiastes', 'Eccl', 'OT', 12],
  [22, 'Song of Solomon', 'Song', 'OT', 8],
  [23, 'Isaiah', 'Isa', 'OT', 66],
  [24, 'Jeremiah', 'Jer', 'OT', 52],
  [25, 'Lamentations', 'Lam', 'OT', 5],
  [26, 'Ezekiel', 'Ezek', 'OT', 48],
  [27, 'Daniel', 'Dan', 'OT', 12],
  [28, 'Hosea', 'Hos', 'OT', 14],
  [29, 'Joel', 'Joel', 'OT', 3],
  [30, 'Amos', 'Amos', 'OT', 9],
  [31, 'Obadiah', 'Obad', 'OT', 1],
  [32, 'Jonah', 'Jonah', 'OT', 4],
  [33, 'Micah', 'Mic', 'OT', 7],
  [34, 'Nahum', 'Nah', 'OT', 3],
  [35, 'Habakkuk', 'Hab', 'OT', 3],
  [36, 'Zephaniah', 'Zeph', 'OT', 3],
  [37, 'Haggai', 'Hag', 'OT', 2],
  [38, 'Zechariah', 'Zech', 'OT', 14],
  [39, 'Malachi', 'Mal', 'OT', 4],
  [40, 'Matthew', 'Matt', 'NT', 28],
  [41, 'Mark', 'Mark', 'NT', 16],
  [42, 'Luke', 'Luke', 'NT', 24],
  [43, 'John', 'John', 'NT', 21],
  [44, 'Acts', 'Acts', 'NT', 28],
  [45, 'Romans', 'Rom', 'NT', 16],
  [46, '1 Corinthians', '1Cor', 'NT', 16],
  [47, '2 Corinthians', '2Cor', 'NT', 13],
  [48, 'Galatians', 'Gal', 'NT', 6],
  [49, 'Ephesians', 'Eph', 'NT', 6],
  [50, 'Philippians', 'Phil', 'NT', 4],
  [51, 'Colossians', 'Col', 'NT', 4],
  [52, '1 Thessalonians', '1Thess', 'NT', 5],
  [53, '2 Thessalonians', '2Thess', 'NT', 3],
  [54, '1 Timothy', '1Tim', 'NT', 6],
  [55, '2 Timothy', '2Tim', 'NT', 4],
  [56, 'Titus', 'Titus', 'NT', 3],
  [57, 'Philemon', 'Phlm', 'NT', 1],
  [58, 'Hebrews', 'Heb', 'NT', 13],
  [59, 'James', 'Jas', 'NT', 5],
  [60, '1 Peter', '1Pet', 'NT', 5],
  [61, '2 Peter', '2Pet', 'NT', 3],
  [62, '1 John', '1John', 'NT', 5],
  [63, '2 John', '2John', 'NT', 1],
  [64, '3 John', '3John', 'NT', 1],
  [65, 'Jude', 'Jude', 'NT', 1],
  [66, 'Revelation', 'Rev', 'NT', 22],
];

/** Popular OpenBible-style cross-references (votes approximate). */
const CROSS_REFS = [
  [43, 3, 16, 45, 5, 8, 8, 120],
  [43, 3, 16, 62, 4, 9, 10, 110],
  [43, 3, 16, 49, 2, 8, 9, 100],
  [43, 3, 16, 45, 8, 32, 32, 95],
  [43, 3, 16, 48, 2, 20, 20, 90],
  [45, 8, 28, 24, 29, 11, 11, 100],
  [45, 8, 28, 1, 50, 20, 20, 85],
  [45, 8, 28, 49, 1, 11, 11, 80],
  [45, 8, 1, 43, 5, 24, 24, 90],
  [45, 8, 1, 48, 5, 1, 1, 75],
  [58, 11, 1, 45, 10, 17, 17, 100],
  [58, 11, 1, 47, 5, 7, 7, 85],
  [58, 11, 1, 59, 2, 17, 17, 80],
  [23, 40, 31, 19, 27, 14, 14, 90],
  [23, 40, 31, 47, 4, 16, 18, 80],
  [23, 40, 31, 50, 4, 13, 13, 70],
  [40, 5, 14, 41, 9, 50, 50, 85],
  [40, 5, 16, 50, 2, 15, 15, 80],
  [40, 6, 33, 42, 12, 31, 31, 90],
  [40, 11, 28, 24, 31, 25, 25, 85],
  [19, 23, 1, 23, 40, 11, 11, 95],
  [19, 23, 4, 23, 43, 2, 2, 80],
  [19, 119, 105, 20, 6, 23, 23, 75],
  [50, 4, 13, 47, 12, 9, 10, 85],
  [50, 4, 6, 40, 6, 25, 34, 90],
  [50, 4, 7, 43, 14, 27, 27, 80],
  [49, 2, 8, 8, 2, 8, 8, 100],
  [49, 2, 8, 45, 3, 24, 24, 90],
  [49, 2, 8, 56, 3, 5, 5, 70],
  [49, 6, 10, 23, 59, 17, 17, 85],
  [1, 1, 1, 43, 1, 1, 3, 100],
  [1, 1, 1, 51, 1, 16, 17, 80],
  [1, 1, 27, 40, 19, 4, 4, 90],
  [42, 15, 11, 42, 15, 20, 24, 70],
  [42, 15, 20, 49, 2, 4, 5, 75],
  [44, 2, 38, 45, 10, 9, 10, 85],
  [44, 2, 42, 58, 10, 24, 25, 70],
  [59, 1, 2, 45, 5, 3, 5, 90],
  [59, 1, 5, 20, 2, 3, 6, 80],
  [62, 1, 9, 23, 1, 18, 18, 85],
  [62, 4, 8, 43, 3, 16, 16, 100],
  [66, 21, 4, 23, 25, 8, 8, 90],
  [66, 3, 20, 43, 14, 23, 23, 80],
  [20, 3, 5, 19, 37, 5, 5, 85],
  [20, 3, 5, 23, 26, 3, 4, 80],
  [33, 6, 8, 28, 6, 6, 6, 75],
  [33, 6, 8, 40, 23, 23, 23, 70],
  [35, 2, 4, 45, 1, 17, 17, 100],
  [48, 2, 20, 45, 6, 6, 6, 90],
  [48, 5, 22, 49, 5, 9, 9, 80],
  [55, 3, 16, 19, 119, 105, 105, 85],
  [55, 1, 7, 23, 41, 10, 10, 80],
];

/** Sample verse_words for John 3:16 (WEB) — tap-to-define demo. */
const JOHN_316_WORDS = [
  ['For', null],
  ['God', 'G2316'],
  ['so', null],
  ['loved', 'G25'],
  ['the', null],
  ['world', 'G2889'],
  ['that', null],
  ['he', null],
  ['gave', 'G1325'],
  ['his', null],
  ['one', null],
  ['and', null],
  ['only', 'G3439'],
  ['Son', 'G5207'],
  ['that', null],
  ['whoever', null],
  ['believes', 'G4100'],
  ['in', null],
  ['him', null],
  ['should', null],
  ['not', null],
  ['perish', 'G622'],
  ['but', null],
  ['have', null],
  ['eternal', 'G166'],
  ['life', 'G2222'],
];

function parseStrongsJs(filePath, language) {
  if (!fs.existsSync(filePath)) return [];
  let raw = fs.readFileSync(filePath, 'utf8');
  const idx = raw.indexOf('{');
  if (idx < 0) return [];
  raw = raw.slice(idx);
  // File ends with }; or };
  const end = raw.lastIndexOf('}');
  raw = raw.slice(0, end + 1);
  let dict;
  try {
    dict = JSON.parse(raw);
  } catch {
    // Some files use unquoted keys — eval carefully in Node sandbox alternative:
    dict = Function(`"use strict"; return (${raw});`)();
  }
  const rows = [];
  for (const [number, entry] of Object.entries(dict)) {
    rows.push({
      number: number.startsWith('H') || number.startsWith('G') ? number : `${language === 'hebrew' ? 'H' : 'G'}${number}`,
      lemma: entry.lemma ?? entry.wlm ?? '',
      transliteration: entry.xlit ?? entry.translit ?? entry.pron ?? '',
      definition: [entry.strongs_def, entry.kjv_def, entry.derivation].filter(Boolean).join(' — '),
      language,
    });
  }
  return rows;
}

/** Protestant canon USFX / OSIS book ids → 1..66 */
const USFX_BOOK_IDS = {
  GEN: 1, EXO: 2, LEV: 3, NUM: 4, DEU: 5, JOS: 6, JDG: 7, RUT: 8,
  '1SA': 9, '2SA': 10, '1KI': 11, '2KI': 12, '1CH': 13, '2CH': 14,
  EZR: 15, NEH: 16, EST: 17, JOB: 18, PSA: 19, PS: 19, PRO: 20, ECC: 21,
  SNG: 22, SOS: 22, ISA: 23, JER: 24, LAM: 25, EZK: 26, EZE: 26, DAN: 27,
  HOS: 28, JOL: 29, AMO: 30, OBA: 31, JON: 32, MIC: 33, NAM: 34, NAH: 34,
  HAB: 35, ZEP: 36, HAG: 37, ZEC: 38, MAL: 39, MAT: 40, MRK: 41, LUK: 42,
  JHN: 43, ACT: 44, ROM: 45, '1CO': 46, '2CO': 47, GAL: 48, EPH: 49,
  PHP: 50, COL: 51, '1TH': 52, '2TH': 53, '1TI': 54, '2TI': 55, TIT: 56,
  PHM: 57, HEB: 58, JAS: 59, '1PE': 60, '2PE': 61, '1JN': 62, '2JN': 63,
  '3JN': 64, JUD: 65, REV: 66,
};

function decodeXmlEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

function cleanInlineXml(fragment) {
  return decodeXmlEntities(
    fragment
      // Drop footnotes / cross-refs / study notes entirely
      .replace(/<f\b[\s\S]*?<\/f>/gi, '')
      .replace(/<x\b[\s\S]*?<\/x>/gi, '')
      .replace(/<note\b[\s\S]*?<\/note>/gi, '')
      .replace(/<ref\b[\s\S]*?<\/ref>/gi, '')
      // Keep text inside word/milestone tags
      .replace(/<[^>]+>/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Tokenize a USFX verse fragment into display words + optional Strong's numbers. */
function extractUsfxWords(fragment) {
  // Drop notes, then remove every non-<w> tag so style/sfm attributes never
  // leak as tokens (e.g. style="b", style="q2">And).
  const stripped = fragment
    .replace(/<f\b[\s\S]*?<\/f>/gi, ' ')
    .replace(/<x\b[\s\S]*?<\/x>/gi, ' ')
    .replace(/<note\b[\s\S]*?<\/note>/gi, ' ')
    .replace(/<ref\b[\s\S]*?<\/ref>/gi, ' ')
    .replace(/<\/?(?!w\b)[a-zA-Z][^>]*>/g, ' ');

  const words = [];
  let position = 0;
  const re = /<w\b([^>]*)>([\s\S]*?)<\/w>|([^<]+)/gi;
  let m;
  while ((m = re.exec(stripped))) {
    if (m[1] != null) {
      const strongs = (m[1].match(/\bs="([HG]\d+)"/i) || [])[1]?.toUpperCase() ?? null;
      const word = cleanInlineXml(m[2]);
      if (!word) continue;
      words.push({ position: position++, word, strongs_number: strongs });
    } else {
      const plain = cleanInlineXml(m[3] || '');
      if (!plain) continue;
      for (const token of plain.split(/\s+/)) {
        if (!token) continue;
        // Defensive: skip any residual attribute crumbs
        if (/^(?:style|sfm|level|class|id)\s*=/i.test(token) || /[<>]/.test(token)) continue;
        words.push({ position: position++, word: token, strongs_number: null });
      }
    }
  }
  return words;
}

/**
 * Parse Zefania XML → [{bookId, chapter, verse, text}]
 */
function parseZefania(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const verses = [];
  const bookRe = /<BIBLEBOOK\b([^>]*)>([\s\S]*?)<\/BIBLEBOOK>/gi;
  let bookMatch;
  while ((bookMatch = bookRe.exec(raw))) {
    const attrs = bookMatch[1];
    const body = bookMatch[2];
    const bookId = Number((attrs.match(/\bbnumber="(\d+)"/i) || [])[1]);
    if (!bookId || bookId < 1 || bookId > 66) continue;
    const chapRe = /<CHAPTER\b([^>]*)>([\s\S]*?)<\/CHAPTER>/gi;
    let chapMatch;
    while ((chapMatch = chapRe.exec(body))) {
      const chapter = Number((chapMatch[1].match(/\bcnumber="(\d+)"/i) || [])[1]);
      if (!chapter) continue;
      const versRe = /<VERS\b([^>]*)>([\s\S]*?)<\/VERS>/gi;
      let versMatch;
      while ((versMatch = versRe.exec(chapMatch[2]))) {
        const verse = Number((versMatch[1].match(/\bvnumber="(\d+)"/i) || [])[1]);
        const text = cleanInlineXml(versMatch[2]);
        if (!verse || !text) continue;
        verses.push({ bookId, chapter, verse, text });
      }
    }
  }
  return verses;
}

/**
 * Parse USFX XML (canonical 66 only) → [{bookId, chapter, verse, text, words?}]
 * When `keepWords` is true, attaches per-token Strong's maps (used for BSB lexicon).
 */
function parseUsfx(filePath, { keepWords = false } = {}) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const verses = [];
  const bookRe = /<book\b([^>]*)>([\s\S]*?)<\/book>/gi;
  let bookMatch;
  while ((bookMatch = bookRe.exec(raw))) {
    const idAttr = (bookMatch[1].match(/\bid="([A-Z0-9]+)"/i) || [])[1];
    const bookId = USFX_BOOK_IDS[idAttr?.toUpperCase()];
    if (!bookId) continue;
    const body = bookMatch[2];

    // Split on chapter milestones; first chunk is pre-chapter front matter.
    const parts = body.split(/<c\b[^>]*\/?>/i);
    // Re-find chapter numbers in order of appearance
    const chapIds = [...body.matchAll(/<c\b([^>]*)\/?>/gi)].map((m) =>
      Number((m[1].match(/\bid="(\d+)"/i) || [])[1])
    );
    for (let i = 0; i < chapIds.length; i++) {
      const chapter = chapIds[i];
      if (!chapter) continue;
      const chunk = parts[i + 1] || '';
      // Verses: <v id="N" .../> ... <ve />
      const verseRe = /<v\b([^>]*)\/?\s*>([\s\S]*?)<ve\s*\/>/gi;
      let vMatch;
      while ((vMatch = verseRe.exec(chunk))) {
        const verse = Number((vMatch[1].match(/\bid="(\d+)"/i) || [])[1]);
        const fragment = vMatch[2];
        const text = cleanInlineXml(fragment);
        if (!verse || !text) continue;
        const row = { bookId, chapter, verse, text };
        if (keepWords) row.words = extractUsfxWords(fragment);
        verses.push(row);
      }
    }
  }
  return verses;
}

function insertTranslation(insertVerse, insertWord, counter, code, rows) {
  let count = 0;
  let wordCount = 0;
  let taggedCount = 0;
  for (const row of rows) {
    const verseId = counter.id++;
    insertVerse.run(verseId, code, row.bookId, row.chapter, row.verse, row.text);
    count++;
    if (row.words?.length && insertWord) {
      for (const w of row.words) {
        insertWord.run(verseId, w.position, w.word, w.strongs_number);
        wordCount++;
        if (w.strongs_number) taggedCount++;
      }
    }
  }
  console.log(
    `${code} verses: ${count}` +
      (wordCount ? ` (words: ${wordCount}, Strong's-tagged: ${taggedCount})` : '')
  );
  return count;
}

function main() {
  fs.mkdirSync(bibleDir, { recursive: true });

  const webPath = path.join(sourceDir, 'getbible-web.json');
  if (!fs.existsSync(webPath)) {
    console.error('Missing raw/bible/getbible-web.json — run `npm run fetch:bible-sources` first.');
    process.exit(1);
  }

  if (fs.existsSync(outPath)) fs.unlinkSync(outPath);

  const db = new Database(outPath);
  db.pragma('journal_mode = OFF');
  db.pragma('synchronous = OFF');

  db.exec(`
    CREATE TABLE books (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      abbreviation TEXT NOT NULL,
      testament TEXT NOT NULL,
      chapter_count INTEGER NOT NULL
    );
    CREATE TABLE verses (
      id INTEGER PRIMARY KEY,
      translation TEXT NOT NULL,
      book_id INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      text TEXT NOT NULL,
      UNIQUE (translation, book_id, chapter, verse)
    );
    CREATE TABLE strongs (
      number TEXT PRIMARY KEY,
      lemma TEXT,
      transliteration TEXT,
      definition TEXT,
      language TEXT
    );
    CREATE TABLE verse_words (
      verse_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      word TEXT NOT NULL,
      strongs_number TEXT,
      PRIMARY KEY (verse_id, position)
    );
    CREATE TABLE cross_references (
      from_book INTEGER,
      from_chapter INTEGER,
      from_verse INTEGER,
      to_book INTEGER,
      to_chapter INTEGER,
      to_verse_start INTEGER,
      to_verse_end INTEGER,
      votes INTEGER
    );
  `);

  const insertBook = db.prepare(
    `INSERT INTO books (id, name, abbreviation, testament, chapter_count) VALUES (?, ?, ?, ?, ?)`
  );
  const insertVerse = db.prepare(
    `INSERT INTO verses (id, translation, book_id, chapter, verse, text) VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertWord = db.prepare(
    `INSERT INTO verse_words (verse_id, position, word, strongs_number) VALUES (?, ?, ?, ?)`
  );

  const insertMany = db.transaction(() => {
    for (const b of BOOKS) insertBook.run(...b);

    const counter = { id: 1 };

    const web = JSON.parse(fs.readFileSync(webPath, 'utf8'));
    let webCount = 0;
    for (const book of web.books) {
      const bookId = book.nr;
      for (const ch of book.chapters) {
        for (const v of ch.verses) {
          insertVerse.run(counter.id++, 'WEB', bookId, v.chapter, v.verse, (v.text || '').trim());
          webCount++;
        }
      }
    }
    console.log(`WEB verses: ${webCount}`);

    const webbePath = path.join(sourceDir, 'eng-gb-webbe.usfx.xml');
    if (fs.existsSync(webbePath)) {
      insertTranslation(insertVerse, null, counter, 'WEBBE', parseUsfx(webbePath));
    } else {
      console.warn('eng-gb-webbe.usfx.xml missing — skipping WEBBE');
    }

    const bsbPath = path.join(sourceDir, 'eng-bsb.usfx.xml');
    if (fs.existsSync(bsbPath)) {
      insertTranslation(
        insertVerse,
        insertWord,
        counter,
        'BSB',
        parseUsfx(bsbPath, { keepWords: true })
      );
    } else {
      console.warn('eng-bsb.usfx.xml missing — skipping BSB');
    }

    const asvPath = path.join(sourceDir, 'eng-asv.zefania.xml');
    if (fs.existsSync(asvPath)) {
      insertTranslation(insertVerse, null, counter, 'ASV', parseZefania(asvPath));
    } else {
      console.warn('eng-asv.zefania.xml missing — skipping ASV');
    }

    const kjvPath = path.join(sourceDir, 'en_kjv.json');
    if (fs.existsSync(kjvPath)) {
      const raw = fs.readFileSync(kjvPath, 'utf8').replace(/^\uFEFF/, '');
      const kjv = JSON.parse(raw);
      let kjvCount = 0;
      // thiagobodruk format: [{ abbrev, chapters: string[][] }, ...] in canonical order
      kjv.forEach((book, index) => {
        const bookId = index + 1;
        (book.chapters || []).forEach((verses, chIndex) => {
          const chapter = chIndex + 1;
          (verses || []).forEach((text, vIndex) => {
            const cleaned = String(text || '')
              .replace(/\{[^}]*\}/g, '') // strip KJV translator notes
              .replace(/\s+/g, ' ')
              .trim();
            if (!cleaned) return;
            insertVerse.run(counter.id++, 'KJV', bookId, chapter, vIndex + 1, cleaned);
            kjvCount++;
          });
        });
      });
      console.log(`KJV verses: ${kjvCount}`);
    } else {
      console.warn('en_kjv.json missing — skipping KJV');
    }

    const hebrew = parseStrongsJs(path.join(sourceDir, 'strongs-hebrew.json'), 'hebrew');
    const greek = parseStrongsJs(path.join(sourceDir, 'strongs-greek.json'), 'greek');
    const insertStrongs = db.prepare(
      `INSERT OR REPLACE INTO strongs (number, lemma, transliteration, definition, language) VALUES (?, ?, ?, ?, ?)`
    );
    for (const row of [...hebrew, ...greek]) {
      insertStrongs.run(row.number, row.lemma, row.transliteration, row.definition, row.language);
    }
    console.log(`Strong's entries: ${hebrew.length + greek.length}`);

    const insertXref = db.prepare(
      `INSERT INTO cross_references (from_book, from_chapter, from_verse, to_book, to_chapter, to_verse_start, to_verse_end, votes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of CROSS_REFS) insertXref.run(...row);
    console.log(`Cross-refs: ${CROSS_REFS.length}`);

    const john316 = db
      .prepare(`SELECT id FROM verses WHERE translation='WEB' AND book_id=43 AND chapter=3 AND verse=16`)
      .get();
    if (john316) {
      const insertWord = db.prepare(
        `INSERT INTO verse_words (verse_id, position, word, strongs_number) VALUES (?, ?, ?, ?)`
      );
      JOHN_316_WORDS.forEach(([word, strongs], i) => {
        insertWord.run(john316.id, i, word, strongs);
      });
      console.log(`Tagged John 3:16 with ${JOHN_316_WORDS.length} words`);
    }
  });

  insertMany();

  console.log('Building FTS + Strong\'s indexes…');
  db.exec(`
    CREATE VIRTUAL TABLE verses_fts USING fts5(
      text,
      content='verses',
      content_rowid='id'
    );
    INSERT INTO verses_fts(rowid, text) SELECT id, text FROM verses;
    CREATE INDEX idx_verse_words_strongs ON verse_words(strongs_number);
    CREATE INDEX idx_verses_lookup ON verses(translation, book_id, chapter, verse);
  `);

  db.close();
  const sizeMb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Wrote ${outPath} (${sizeMb} MB)`);
}

main();
