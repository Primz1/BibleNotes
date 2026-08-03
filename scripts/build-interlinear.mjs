/**
 * Build assets/bible/interlinear.db — self-hosted BSB interlinear + Strong's lexemes.
 * Run: node scripts/build-interlinear.mjs
 *
 * Sources (build-time only; see ATTRIBUTION.md):
 * - BSB Interlinear USJ + Full Strong's USJ (public domain) — berean.bible / BSB-publishing
 * - Open Scriptures Strong's Hebrew/Greek JSON (public domain)
 *
 * Runtime: offline only. No network lookups.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const bibleDir = path.join(root, 'assets', 'bible');
const sourceDir = path.join(root, 'raw', 'bible');
const rawInt = path.join(root, 'raw', 'bsb', 'int_usj');
const rawFull = path.join(root, 'raw', 'bsb', 'full_strongs_usj');
const outPath = path.join(bibleDir, 'interlinear.db');

/** USFX/USJ book code → { id: 1..66, osis } */
const BOOKS = [
  ['GEN', 1, 'Gen'],
  ['EXO', 2, 'Exod'],
  ['LEV', 3, 'Lev'],
  ['NUM', 4, 'Num'],
  ['DEU', 5, 'Deut'],
  ['JOS', 6, 'Josh'],
  ['JDG', 7, 'Judg'],
  ['RUT', 8, 'Ruth'],
  ['1SA', 9, '1Sam'],
  ['2SA', 10, '2Sam'],
  ['1KI', 11, '1Kgs'],
  ['2KI', 12, '2Kgs'],
  ['1CH', 13, '1Chr'],
  ['2CH', 14, '2Chr'],
  ['EZR', 15, 'Ezra'],
  ['NEH', 16, 'Neh'],
  ['EST', 17, 'Esth'],
  ['JOB', 18, 'Job'],
  ['PSA', 19, 'Ps'],
  ['PRO', 20, 'Prov'],
  ['ECC', 21, 'Eccl'],
  ['SNG', 22, 'Song'],
  ['ISA', 23, 'Isa'],
  ['JER', 24, 'Jer'],
  ['LAM', 25, 'Lam'],
  ['EZK', 26, 'Ezek'],
  ['DAN', 27, 'Dan'],
  ['HOS', 28, 'Hos'],
  ['JOL', 29, 'Joel'],
  ['AMO', 30, 'Amos'],
  ['OBA', 31, 'Obad'],
  ['JON', 32, 'Jonah'],
  ['MIC', 33, 'Mic'],
  ['NAM', 34, 'Nah'],
  ['HAB', 35, 'Hab'],
  ['ZEP', 36, 'Zeph'],
  ['HAG', 37, 'Hag'],
  ['ZEC', 38, 'Zech'],
  ['MAL', 39, 'Mal'],
  ['MAT', 40, 'Matt'],
  ['MRK', 41, 'Mark'],
  ['LUK', 42, 'Luke'],
  ['JHN', 43, 'John'],
  ['ACT', 44, 'Acts'],
  ['ROM', 45, 'Rom'],
  ['1CO', 46, '1Cor'],
  ['2CO', 47, '2Cor'],
  ['GAL', 48, 'Gal'],
  ['EPH', 49, 'Eph'],
  ['PHP', 50, 'Phil'],
  ['COL', 51, 'Col'],
  ['1TH', 52, '1Thess'],
  ['2TH', 53, '2Thess'],
  ['1TI', 54, '1Tim'],
  ['2TI', 55, '2Tim'],
  ['TIT', 56, 'Titus'],
  ['PHM', 57, 'Phlm'],
  ['HEB', 58, 'Heb'],
  ['JAS', 59, 'Jas'],
  ['1PE', 60, '1Pet'],
  ['2PE', 61, '2Pet'],
  ['1JN', 62, '1John'],
  ['2JN', 63, '2John'],
  ['3JN', 64, '3John'],
  ['JUD', 65, 'Jude'],
  ['REV', 66, 'Rev'],
];

const BOOK_BY_CODE = Object.fromEntries(BOOKS.map(([code, id, osis]) => [code, { id, osis }]));

function textOf(node) {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && node.content != null) return textOf(node.content);
  return '';
}

/**
 * Walk a USJ book document and yield per-verse word arrays.
 * kind: 'rb' (interlinear surface/gloss) | 'w' (strongs + english gloss)
 */
function extractBookVerses(doc, kind) {
  /** @type {Map<string, object[]>} */
  const verses = new Map();
  let chapter = 0;
  let verse = 0;

  const push = (item) => {
    if (!chapter || !verse) return;
    const key = `${chapter}:${verse}`;
    if (!verses.has(key)) verses.set(key, []);
    verses.get(key).push(item);
  };

  const walkPara = (nodes) => {
    if (!Array.isArray(nodes)) return;
    for (const c of nodes) {
      if (!c || typeof c !== 'object') continue;
      if (c.type === 'verse') {
        verse = Number(c.number) || 0;
        continue;
      }
      if (c.type === 'char' && kind === 'rb' && c.marker === 'rb') {
        push({
          surface: String(c.gloss || '').trim(),
          gloss: textOf(c.content).trim(),
        });
      } else if (c.type === 'char' && kind === 'w' && c.marker === 'w') {
        const strong = String(c.strong || '')
          .trim()
          .toUpperCase()
          .replace(/^(\d)/, (m, d, offset, s) => {
            // ensure H/G prefix if missing — BSB usually includes it
            return m;
          });
        let sn = strong;
        if (sn && !/^[HG]\d+/.test(sn)) {
          // leave as-is; validation will orphan
        }
        push({
          strong: sn || null,
          gloss: textOf(c.content).trim(),
        });
      } else if (Array.isArray(c.content)) {
        walkPara(c.content);
      }
    }
  };

  for (const node of doc.content || []) {
    if (node.type === 'chapter') {
      chapter = Number(node.number) || 0;
      verse = 0;
      continue;
    }
    if (node.type === 'para') walkPara(node.content);
  }

  return verses;
}

function parseStrongsJs(filePath, language) {
  if (!fs.existsSync(filePath)) return [];
  let raw = fs.readFileSync(filePath, 'utf8');
  const idx = raw.indexOf('{');
  if (idx < 0) return [];
  raw = raw.slice(idx);
  const end = raw.lastIndexOf('}');
  raw = raw.slice(0, end + 1);
  let dict;
  try {
    dict = JSON.parse(raw);
  } catch {
    dict = Function(`"use strict"; return (${raw});`)();
  }
  const rows = [];
  for (const [number, entry] of Object.entries(dict)) {
    const id =
      number.startsWith('H') || number.startsWith('G')
        ? number
        : `${language === 'hebrew' ? 'H' : 'G'}${number}`;
    const short = entry.strongs_def || entry.kjv_def || '';
    const definition = [entry.strongs_def, entry.kjv_def, entry.derivation]
      .filter(Boolean)
      .join(' — ');
    rows.push({
      id: id.toUpperCase(),
      lemma: entry.lemma ?? entry.wlm ?? '',
      translit: entry.xlit ?? entry.translit ?? entry.pron ?? '',
      pronunciation: entry.pron ?? entry.xlit ?? '',
      pos: entry.pos || null,
      short_def: short,
      definition,
      derivation: entry.derivation || null,
      language,
    });
  }
  return rows;
}

function buildAlignment(text, tokens) {
  /** @type {{ span: [number, number], token_ids: string[] }[]} */
  const alignment = [];
  let cursor = 0;
  const lower = text.toLowerCase();

  for (const tok of tokens) {
    const gloss = (tok.gloss || '').replace(/^\[|\]$/g, '').trim();
    if (!gloss || gloss === '-') {
      alignment.push({ span: [cursor, cursor], token_ids: [tok.id] });
      continue;
    }
    const needle = gloss.toLowerCase();
    let idx = lower.indexOf(needle, cursor);
    if (idx < 0) {
      // try first word of multi-word gloss
      const first = needle.split(/\s+/)[0];
      idx = first ? lower.indexOf(first, cursor) : -1;
      if (idx < 0) {
        alignment.push({ span: [cursor, cursor], token_ids: [tok.id] });
        continue;
      }
      const end = idx + first.length;
      alignment.push({ span: [idx, end], token_ids: [tok.id] });
      cursor = end;
      continue;
    }
    const end = idx + needle.length;
    alignment.push({ span: [idx, end], token_ids: [tok.id] });
    cursor = end;
  }
  return alignment;
}

function bookCodeFromFilename(name) {
  const m = name.match(/^\d{2}([0-9A-Z]{3})BSB_/i);
  return m?.[1]?.toUpperCase() ?? null;
}

function main() {
  if (!fs.existsSync(rawInt) || !fs.existsSync(rawFull)) {
    console.error(
      'Missing raw/bsb/int_usj or raw/bsb/full_strongs_usj — run `npm run fetch:bible-sources` first.'
    );
    process.exit(1);
  }

  fs.mkdirSync(bibleDir, { recursive: true });

  const tmpPath = `${outPath}.tmp`;
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
  const db = new Database(tmpPath);
  db.pragma('journal_mode = OFF');
  db.pragma('synchronous = OFF');

  db.exec(`
    CREATE TABLE lexemes (
      id TEXT PRIMARY KEY,
      lemma TEXT,
      translit TEXT,
      pronunciation TEXT,
      pos TEXT,
      short_def TEXT,
      definition TEXT,
      derivation TEXT,
      language TEXT
    );
    CREATE TABLE tokens (
      id TEXT PRIMARY KEY,
      book TEXT NOT NULL,
      book_id INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      position INTEGER NOT NULL,
      surface TEXT NOT NULL,
      translit TEXT,
      strongs TEXT,
      lemma TEXT,
      morph TEXT,
      gloss TEXT
    );
    CREATE TABLE verses (
      ref TEXT PRIMARY KEY,
      book TEXT NOT NULL,
      book_id INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      text TEXT NOT NULL,
      alignment_json TEXT NOT NULL
    );
  `);

  const insertLex = db.prepare(
    `INSERT OR REPLACE INTO lexemes
     (id, lemma, translit, pronunciation, pos, short_def, definition, derivation, language)
     VALUES (@id, @lemma, @translit, @pronunciation, @pos, @short_def, @definition, @derivation, @language)`
  );
  const insertTok = db.prepare(
    `INSERT INTO tokens
     (id, book, book_id, chapter, verse, position, surface, translit, strongs, lemma, morph, gloss)
     VALUES (@id, @book, @book_id, @chapter, @verse, @position, @surface, @translit, @strongs, @lemma, @morph, @gloss)`
  );
  const insertVerse = db.prepare(
    `INSERT INTO verses (ref, book, book_id, chapter, verse, text, alignment_json)
     VALUES (@ref, @book, @book_id, @chapter, @verse, @text, @alignment_json)`
  );

  const hebrew = parseStrongsJs(path.join(sourceDir, 'strongs-hebrew.json'), 'hebrew');
  const greek = parseStrongsJs(path.join(sourceDir, 'strongs-greek.json'), 'greek');
  /** @type {Map<string, {lemma:string, translit:string}>} */
  const lexMap = new Map();
  const lexTx = db.transaction(() => {
    for (const row of [...hebrew, ...greek]) {
      insertLex.run(row);
      lexMap.set(row.id, { lemma: row.lemma, translit: row.translit });
    }
  });
  lexTx();
  console.log(`Lexemes: ${hebrew.length + greek.length}`);

  const intFiles = fs.readdirSync(rawInt).filter((f) => f.endsWith('.usj')).sort();
  let tokenCount = 0;
  let verseCount = 0;
  const orphanStrongs = new Set();

  const buildTx = db.transaction(() => {
    for (const file of intFiles) {
      const code = bookCodeFromFilename(file);
      const meta = code ? BOOK_BY_CODE[code] : null;
      if (!meta) {
        console.warn('Skip unknown book file', file);
        continue;
      }
      const fullName = file.replace('_int.usj', '_full_strongs.usj');
      const intPath = path.join(rawInt, file);
      const fullPath = path.join(rawFull, fullName);
      if (!fs.existsSync(fullPath)) {
        console.warn('Missing full_strongs twin for', file);
        continue;
      }

      const intDoc = JSON.parse(fs.readFileSync(intPath, 'utf8'));
      const fullDoc = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const intVerses = extractBookVerses(intDoc, 'rb');
      const fullVerses = extractBookVerses(fullDoc, 'w');

      for (const [key, intWords] of intVerses) {
        const [chStr, vStr] = key.split(':');
        const chapter = Number(chStr);
        const verse = Number(vStr);
        const fullWords = fullVerses.get(key) || [];
        const n = Math.max(intWords.length, fullWords.length);
        const tokens = [];

        for (let i = 0; i < n; i++) {
          const iw = intWords[i] || { surface: '', gloss: '' };
          const fw = fullWords[i] || { strong: null, gloss: '' };
          const position = i + 1;
          const id = `${meta.osis}.${chapter}.${verse}#${position}`;
          const strongs = fw.strong || null;
          const gloss = iw.gloss || fw.gloss || '';
          const surface = iw.surface || gloss || '·';
          const lex = strongs ? lexMap.get(strongs) : null;
          if (strongs && !lex) orphanStrongs.add(strongs);

          const row = {
            id,
            book: meta.osis,
            book_id: meta.id,
            chapter,
            verse,
            position,
            surface,
            translit: lex?.translit ?? null,
            strongs,
            lemma: lex?.lemma ?? null,
            morph: null,
            gloss,
          };
          insertTok.run(row);
          tokens.push(row);
          tokenCount++;
        }

        const text = tokens
          .map((t) => t.gloss)
          .filter((g) => g && g !== '-')
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        const ref = `${meta.osis}.${chapter}.${verse}`;
        const alignment = buildAlignment(text, tokens);
        insertVerse.run({
          ref,
          book: meta.osis,
          book_id: meta.id,
          chapter,
          verse,
          text,
          alignment_json: JSON.stringify(alignment),
        });
        verseCount++;
      }
      process.stdout.write(`  ${meta.osis}`);
    }
  });

  console.log('Building tokens/verses…');
  buildTx();
  console.log(`\nTokens: ${tokenCount}`);
  console.log(`Verses: ${verseCount}`);

  // Optional: rewrite verse.text from bible.db BSB prose.
  // Skipped by default — gloss-joined text is already useful and avoids long OneDrive I/O.
  if (process.env.ALIGN_BSB_PROSE === '1') {
    const biblePath = path.join(bibleDir, 'bible.db');
    if (fs.existsSync(biblePath)) {
      const tmpCopy = path.join(os.tmpdir(), `church-notes-bible-align-${process.pid}.db`);
      try {
        fs.copyFileSync(biblePath, tmpCopy);
        const bible = new Database(tmpCopy, { readonly: true });
        try {
          const rows = bible
            .prepare(`SELECT book_id, chapter, verse, text FROM verses WHERE translation = 'BSB'`)
            .all();
          const update = db.prepare(
            `UPDATE verses SET text = ?, alignment_json = ? WHERE book_id = ? AND chapter = ? AND verse = ?`
          );
          const getToks = db.prepare(
            `SELECT id, gloss FROM tokens WHERE book_id = ? AND chapter = ? AND verse = ? ORDER BY position`
          );
          const updTx = db.transaction(() => {
            for (const r of rows) {
              const toks = getToks.all(r.book_id, r.chapter, r.verse);
              if (!toks.length) continue;
              const alignment = buildAlignment(
                r.text,
                toks.map((t) => ({ id: t.id, gloss: t.gloss }))
              );
              update.run(r.text, JSON.stringify(alignment), r.book_id, r.chapter, r.verse);
            }
          });
          updTx();
          console.log(`Aligned BSB prose from bible.db (${rows.length} verses)`);
        } finally {
          bible.close();
        }
      } finally {
        if (fs.existsSync(tmpCopy)) fs.unlinkSync(tmpCopy);
      }
    }
  } else {
    console.log('Skipping BSB prose align (set ALIGN_BSB_PROSE=1 to enable)');
  }

  // Stub orphan Strong's so every token resolves
  let stubbed = 0;
  const stub = db.prepare(
    `INSERT OR IGNORE INTO lexemes (id, lemma, translit, pronunciation, pos, short_def, definition, derivation, language)
     VALUES (?, ?, '', '', NULL, ?, ?, NULL, ?)`
  );
  for (const id of orphanStrongs) {
    const language = id.startsWith('H') ? 'hebrew' : 'greek';
    stub.run(id, id, `Strong's ${id}`, `Strong's ${id} (definition not in Open Scriptures dump)`, language);
    stubbed++;
  }
  console.log(`Orphan Strong's stubbed: ${stubbed}`);

  db.exec(`
    CREATE INDEX idx_tokens_ref ON tokens(book_id, chapter, verse);
    CREATE INDEX idx_tokens_strongs ON tokens(strongs);
    CREATE INDEX idx_verses_ref ON verses(book_id, chapter, verse);
  `);
  db.pragma('user_version = 1');

  // Validation
  const unresolved = db
    .prepare(
      `SELECT COUNT(*) AS c FROM tokens t
       LEFT JOIN lexemes l ON l.id = t.strongs
       WHERE t.strongs IS NOT NULL AND l.id IS NULL`
    )
    .get().c;
  console.log(`Validation unresolved strongs: ${unresolved}`);
  const integrity = db.pragma('integrity_check', { simple: true });
  console.log(`Validation integrity: ${integrity}`);

  db.close();
  if (fs.existsSync(outPath)) {
    try {
      fs.unlinkSync(outPath);
    } catch {
      const bak = `${outPath}.old`;
      if (fs.existsSync(bak)) fs.unlinkSync(bak);
      fs.renameSync(outPath, bak);
    }
  }
  fs.renameSync(tmpPath, outPath);
  const mb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Wrote ${outPath} (${mb} MB)`);
  if (unresolved !== 0 || integrity !== 'ok') process.exitCode = 1;
}

main();
