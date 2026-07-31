/**
 * One-shot cleanup: remove USFX style/tag crumbs from verse_words in bible.db.
 * Run: node scripts/clean-verse-word-markup.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, '..', 'assets', 'bible', 'bible.db');

const ATTR_PREFIX = /^(?:style|sfm|level|class|id)\s*=/i;
const MARKER_CRUMB =
  /^(?:b|p|q|m|d|li|li1|li2|qr|pc|pmo|nb|cls|bili|ms|mr|r|sp)$/i;

function sanitizeVerseWordToken(raw) {
  let w = String(raw ?? '').trim();
  if (!w) return null;

  const looksLikeMarkup =
    /[<>]/.test(w) ||
    ATTR_PREFIX.test(w) ||
    /^=/.test(w) ||
    w === '/>' ||
    /^\/[a-zA-Z0-9]*\/?>$/.test(w) ||
    /^[a-zA-Z][\w:-]*\/?>$/.test(w);

  if (looksLikeMarkup) {
    const gt = w.lastIndexOf('>');
    w = gt >= 0 ? w.slice(gt + 1).trim() : '';
  }

  if (!w) return null;

  if (
    /[<>]/.test(w) ||
    ATTR_PREFIX.test(w) ||
    /\w+\s*=\s*["']/i.test(w) ||
    w === '/>' ||
    /^\/[a-zA-Z0-9]*\/?>$/.test(w)
  ) {
    return null;
  }

  if (MARKER_CRUMB.test(w)) return null;
  return w;
}

if (!fs.existsSync(dbPath)) {
  console.error('Missing', dbPath);
  process.exit(1);
}

const db = new Database(dbPath);
const rows = db.prepare(`SELECT verse_id, position, word, strongs_number FROM verse_words`).all();

const del = db.prepare(`DELETE FROM verse_words WHERE verse_id = ? AND position = ?`);
const upd = db.prepare(`UPDATE verse_words SET word = ? WHERE verse_id = ? AND position = ?`);

let deleted = 0;
let updated = 0;

const tx = db.transaction(() => {
  for (const row of rows) {
    const cleaned = sanitizeVerseWordToken(row.word);
    if (cleaned == null) {
      del.run(row.verse_id, row.position);
      deleted++;
      continue;
    }
    if (cleaned !== row.word) {
      upd.run(cleaned, row.verse_id, row.position);
      updated++;
    }
  }
});

tx();
db.exec('VACUUM');
db.close();

console.log(`Cleaned verse_words: deleted ${deleted}, updated ${updated}`);
