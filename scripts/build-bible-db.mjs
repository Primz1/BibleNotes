/**
 * Build assets/bible/bible.db from public-domain sources.
 * Run: node scripts/build-bible-db.mjs
 *
 * Sources:
 * - WEB: getbible.net distribution (public domain)
 * - WEBBE: open-bibles eng-gb-webbe.usfx.xml (public domain)
 * - BSB: raw/bsb/full_strongs_usj — berean.bible interlinear USJ (public domain).
 *        Text and Strong's tagging both come from here. eng-bsb.usfx.xml is
 *        still fetched but supplies neither: its word tags are scrambled.
 * - ASV: open-bibles eng-asv.zefania.xml (public domain)
 * - KJV: eng-kjv-crosswire.osis.xml — CrossWire's KJV module (public domain).
 *        The only KJV carrying per-word Strong's tagging; text, tags and
 *        red-letter are all taken from it together.
 * - Strong's: Open Scriptures dictionaries (CC-BY-SA)
 * - Cross-refs: curated OpenBible-style votes for popular passages
 *
 * Copyrighted translations (CSB, ESV, NIV, …) are intentionally excluded.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { extractVerseTokens, bookIdFromUsjFilename } from './lib/usj-words.mjs';
import { parseCrossWireOsis } from './lib/osis-words.mjs';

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


/**
 * Reduce a transliteration to plain letters for sorting and bucketing.
 *
 * Load-bearing, not cosmetic: 871 Hebrew transliterations begin with the aleph
 * mark and 639 with ayin, and many more carry circumflexes and superscripts --
 * eyezriy, roeh, mlal. Bucketing on the raw first character would file 1,510
 * entries under '#' and scatter the rest.
 *
 * Mirrors foldTransliteration in src/features/study/lexiconBrowse.ts, which
 * keeps the tests and the fallback path honest.
 */
function foldTransliteration(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯʰ-˿‐-‧]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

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

/**
 * Words-of-Christ extraction.
 *
 * Every source that marks Jesus' speech does so with one of three notations:
 * USFX `<wj>`, USFM `\wj … \wj*`, or OSIS `<q who="Jesus">` milestones. The
 * functions below turn each into the same thing — character offsets into the
 * *normalized* verse text, so the runtime only ever slices a string.
 *
 * All of this runs at build time. Nothing here ships to the device.
 */

/** Offsets are half-open [start, end) against normalized text. */
function encodeSpans(spans) {
  return spans.map(([a, b]) => `${a}-${b}`).join(',');
}

/**
 * True when the spans cover essentially the whole verse, in which case storing
 * offsets is wasted bytes — a null `spans` column means "all red".
 */
function isWholeVerse(spans, textLength) {
  if (spans.length !== 1) return false;
  const [start, end] = spans[0];
  return start <= 1 && end >= textLength - 1;
}

/**
 * Same normalization as `cleanInlineXml`, but tracking where `<wj>` content
 * lands in the output.
 *
 * Deliberately a separate function rather than a flag on the original: the
 * verse text this produces is asserted identical to `cleanInlineXml`'s output,
 * and that assertion is the entire safety net for offset correctness.
 */
function cleanUsfxWithWjSpans(fragment) {
  // Drop the same note containers first, so their text never reaches offsets.
  const pruned = fragment
    .replace(/<f\b[\s\S]*?<\/f>/gi, '')
    .replace(/<x\b[\s\S]*?<\/x>/gi, '')
    .replace(/<note\b[\s\S]*?<\/note>/gi, '')
    .replace(/<ref\b[\s\S]*?<\/ref>/gi, '');

  let raw = '';
  const marks = [];
  let depth = 0;
  let i = 0;

  while (i < pruned.length) {
    if (pruned[i] === '<') {
      const close = pruned.indexOf('>', i);
      if (close === -1) break;
      const tag = pruned.slice(i + 1, close);
      const name = tag.replace(/^\//, '').split(/[\s/>]/)[0].toLowerCase();
      if (name === 'wj') {
        if (tag.startsWith('/')) {
          depth = Math.max(0, depth - 1);
          if (depth === 0) marks.push({ at: raw.length, open: false });
        } else {
          if (depth === 0) marks.push({ at: raw.length, open: true });
          depth++;
        }
      }
      i = close + 1;
      continue;
    }
    raw += pruned[i];
    i++;
  }

  return finishSpans(raw, marks);
}

/**
 * Collapse whitespace on a raw string while carrying marker positions with it,
 * then decode entities. Shared by the USFX, USFM and OSIS paths so all three
 * produce offsets against identically normalized text.
 */
function finishSpans(raw, marks) {
  // Build the collapsed string, recording where each source index landed.
  let out = '';
  const mapping = new Array(raw.length + 1).fill(0);
  let lastWasSpace = true; // leading whitespace is trimmed
  for (let i = 0; i < raw.length; i++) {
    mapping[i] = out.length;
    const ch = raw[i];
    if (/\s/.test(ch)) {
      if (!lastWasSpace) {
        out += ' ';
        lastWasSpace = true;
      }
      continue;
    }
    out += ch;
    lastWasSpace = false;
  }
  mapping[raw.length] = out.length;

  const trimmedEnd = out.replace(/\s+$/, '').length;
  const clamp = (n) => Math.max(0, Math.min(trimmedEnd, n));

  const spans = [];
  let open = null;
  for (const mark of marks) {
    const at = clamp(mapping[mark.at] ?? out.length);
    if (mark.open) {
      if (open === null) open = at;
    } else if (open !== null) {
      if (at > open) spans.push([open, at]);
      open = null;
    }
  }
  // An unclosed marker runs to the end of the verse — normal in poetry, where
  // \wj is reopened per line and closed only at the end of the speech.
  if (open !== null && trimmedEnd > open) spans.push([open, trimmedEnd]);

  const text = decodeXmlEntities(out.slice(0, trimmedEnd));

  // Entity decoding shortens the string; offsets past a decoded entity would
  // drift. Verses containing both entities and red text are rare, so rather
  // than track that, fall back to whole-verse for them.
  if (text.length !== trimmedEnd && spans.length) {
    return { text, spans: [[0, text.length]], degraded: true };
  }
  return { text, spans, degraded: false };
}

/**
 * Map red-letter spans from one edition of a translation onto another whose
 * text differs slightly.
 *
 * Used for BSB, whose USFX and USFM editions agree on references but match
 * byte-for-byte in only ~86% of verses. Rather than trust offsets across that
 * gap, each marked passage is located by its own content. A span is accepted
 * only when its text appears exactly once in the target, so an ambiguous or
 * reworded passage yields nothing instead of a guess.
 *
 * Returns null when any span fails to place, leaving the verse without red
 * rather than partially or wrongly marked.
 */
function realignSpansByContent(donor, targetText) {
  const out = [];
  let searchFrom = 0;

  for (const [start, end] of donor.redSpans) {
    const needle = donor.text.slice(start, end).trim();
    // Very short fragments ("Yes.") match in too many places to trust.
    if (needle.length < 12) return null;

    const first = targetText.indexOf(needle, searchFrom);
    if (first === -1) return null;
    // Must be unique in the remainder, or we cannot say which one was meant.
    if (targetText.indexOf(needle, first + 1) !== -1) return null;

    out.push([first, first + needle.length]);
    searchFrom = first + needle.length;
  }

  return out.length ? out : null;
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
 */
function parseUsfx(filePath) {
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

        // Red-letter, when the source marks it. The equality check is the
        // safety net: offsets mean nothing unless the tracking parse produced
        // byte-identical text to the one actually stored.
        if (fragment.includes('<wj')) {
          const tracked = cleanUsfxWithWjSpans(fragment);
          if (tracked.spans.length) {
            if (tracked.text === text && !tracked.degraded) {
              row.redSpans = tracked.spans;
            } else {
              // Normalization diverged. Mark the whole verse rather than risk
              // putting red ink on the wrong words.
              row.redSpans = [[0, text.length]];
              row.redDegraded = true;
            }
          }
        }
        verses.push(row);
      }
    }
  }
  return verses;
}

/** OSIS book abbreviations, which differ from USFX's. */
const OSIS_BOOK_IDS = {
  Gen:1,Exod:2,Lev:3,Num:4,Deut:5,Josh:6,Judg:7,Ruth:8,'1Sam':9,'2Sam':10,'1Kgs':11,'2Kgs':12,
  '1Chr':13,'2Chr':14,Ezra:15,Neh:16,Esth:17,Job:18,Ps:19,Prov:20,Eccl:21,Song:22,Isa:23,
  Jer:24,Lam:25,Ezek:26,Dan:27,Hos:28,Joel:29,Amos:30,Obad:31,Jonah:32,Mic:33,Nah:34,Hab:35,
  Zeph:36,Hag:37,Zech:38,Mal:39,Matt:40,Mark:41,Luke:42,John:43,Acts:44,Rom:45,'1Cor':46,
  '2Cor':47,Gal:48,Eph:49,Phil:50,Col:51,'1Thess':52,'2Thess':53,'1Tim':54,'2Tim':55,Titus:56,
  Phlm:57,Heb:58,Jas:59,'1Pet':60,'2Pet':61,'1John':62,'2John':63,'3John':64,Jude:65,Rev:66,
};

/**
 * Parse an OSIS Bible, capturing `<q who="Jesus">` as red-letter spans.
 *
 * OSIS milestones its markup: both verses and quotes appear as empty elements
 * with `sID`/`eID` attributes rather than as containing elements, and a quote
 * can legitimately open in one verse and close in another. So this tracks
 * whether we are inside Jesus-speech as state across the whole book, and
 * converts that state into per-verse spans.
 */
function parseOsis(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  const verses = [];

  // Walk verse by verse; the fragment between a verse's sID and its eID.
  const verseRe = /<verse\b[^>]*osisID="([^"]+)"[^>]*\/>([\s\S]*?)<verse\b[^>]*eID=/gi;
  let m;
  // Jesus-speech carries across verse boundaries, so track it outside the loop.
  let speaking = false;

  while ((m = verseRe.exec(raw)) !== null) {
    const osisId = m[1].split(' ')[0];
    const [bookCode, chapterRaw, verseRaw] = osisId.split('.');
    const bookId = OSIS_BOOK_IDS[bookCode];
    const chapter = Number(chapterRaw);
    const verse = Number(verseRaw);
    const fragment = m[2];

    // Convert Jesus-quote milestones into open/close marks, honouring state
    // inherited from the previous verse.
    const pruned = fragment
      .replace(/<note\b[\s\S]*?<\/note>/gi, '')
      .replace(/<reference\b[\s\S]*?<\/reference>/gi, '');

    let text = '';
    const marks = [];
    if (speaking) marks.push({ at: 0, open: true });

    let i = 0;
    while (i < pruned.length) {
      if (pruned[i] === '<') {
        const close = pruned.indexOf('>', i);
        if (close === -1) break;
        const tag = pruned.slice(i + 1, close);
        if (/^q\b/i.test(tag)) {
          if (/who="Jesus"/i.test(tag) && /\bsID=/i.test(tag)) {
            if (!speaking) marks.push({ at: text.length, open: true });
            speaking = true;
          } else if (/\beID=/i.test(tag) && speaking) {
            marks.push({ at: text.length, open: false });
            speaking = false;
          }
        }
        i = close + 1;
        continue;
      }
      text += pruned[i];
      i++;
    }
    if (speaking) marks.push({ at: text.length, open: false });

    if (!bookId || !chapter || !verse) continue;
    const done = finishSpans(text, marks);
    if (!done.text) continue;
    verses.push({
      bookId,
      chapter,
      verse,
      text: done.text,
      redSpans: done.spans,
      redDegraded: done.degraded,
    });
  }

  return verses;
}

/**
 * Read a directory of USFM books, capturing `\wj … \wj*` spans.
 *
 * Used only as a span donor for BSB — its verse text stays on the USFX edition
 * so the Strong's/interlinear alignment is untouched. Two quirks matter:
 * `\wj` may open before the `\v` marker, and in poetry it is reopened on each
 * line without being closed, so pairing cannot be assumed.
 */
function parseUsfmWithWj(dir) {
  const out = new Map();
  if (!fs.existsSync(dir)) return out;

  for (const file of fs.readdirSync(dir)) {
    if (!/\.usfm$/i.test(file)) continue;
    const raw = fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, '');
    const idMatch = raw.match(/\\id\s+([A-Z0-9]{3})/i);
    const bookId = USFX_BOOK_IDS[idMatch?.[1]?.toUpperCase()];
    if (!bookId) continue;

    // Drop footnote and cross-ref content, matching cleanInlineXml.
    const body = raw
      .replace(/\\f\b[\s\S]*?\\f\*/gi, ' ')
      .replace(/\\x\b[\s\S]*?\\x\*/gi, ' ');

    let chapter = 0;
    let verse = 0;
    let text = '';
    let marks = [];
    let speaking = false;

    const flush = () => {
      if (!chapter || !verse) return;
      if (speaking) marks.push({ at: text.length, open: false });
      const done = finishSpans(text, marks);
      if (done.text) {
        out.set(`${bookId}.${chapter}.${verse}`, {
          text: done.text,
          redSpans: done.spans,
          redDegraded: done.degraded,
        });
      }
      text = '';
      marks = [];
      // `speaking` intentionally survives the flush — a \wj opened before \v
      // continues into the next verse.
      if (speaking) marks.push({ at: 0, open: true });
    };

    // Tokenize on USFM markers, keeping the text between them.
    const tokenRe = /\\([a-z]+\d*)\*?\s?|([^\\]+)/gi;
    let t;
    while ((t = tokenRe.exec(body)) !== null) {
      if (t[2] != null) {
        // Plain text. A verse number follows \v as digits.
        if (verse === 0 && chapter > 0) {
          const vm = t[2].match(/^\s*(\d+)\s?/);
          if (vm) {
            verse = Number(vm[1]);
            text += t[2].slice(vm[0].length);
            continue;
          }
        }
        text += t[2];
        continue;
      }
      const marker = t[1].toLowerCase();
      const isClose = t[0].includes('*');
      if (marker === 'wj') {
        if (isClose) {
          if (speaking) marks.push({ at: text.length, open: false });
          speaking = false;
        } else {
          if (!speaking) marks.push({ at: text.length, open: true });
          speaking = true;
        }
        continue;
      }
      if (marker === 'c') {
        flush();
        chapter = 0;
        verse = 0;
        // The chapter number arrives as the next text token.
        const rest = body.slice(tokenRe.lastIndex).match(/^\s*(\d+)/);
        if (rest) chapter = Number(rest[1]);
        text = '';
        continue;
      }
      if (marker === 'v') {
        flush();
        verse = 0;
        text = '';
        continue;
      }
      // Any other marker is layout; treat as a space so words don't fuse.
      text += ' ';
    }
    flush();
  }

  return out;
}

/**
 * BSB verses and their Strong's tagging, read from the Berean interlinear USJ.
 *
 * This replaced `parseUsfx(..., { keepWords: true })` over eng-bsb.usfx.xml,
 * whose tags are scrambled: it marks "God" in Genesis 1:1 as H8064 ("heavens")
 * and never uses H430 at all. Because every bogus tag still names a real
 * lexicon entry, no structural check caught it for the life of the feature --
 * only the hand-verified pairings in verify-strongs-coverage.mjs did.
 *
 * Taking text and tags from one file is the point. It also puts BSB's text on
 * release v5.4, matching the interlinear and the red-letter donor; previously
 * the text alone was off-cycle, which is why the donor's offsets so often
 * failed to line up.
 */
function parseBsbUsj(dir) {
  const rows = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!file.endsWith('.usj')) continue;
    const bookId = bookIdFromUsjFilename(file);
    if (!bookId) continue;
    const doc = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'));
    for (const [key, entry] of extractVerseTokens(doc)) {
      const [chapter, verse] = key.split(':').map(Number);
      if (!chapter || !verse || !entry.text) continue;
      rows.push({ bookId, chapter, verse, text: entry.text, words: entry.words });
    }
  }
  rows.sort((a, b) => a.bookId - b.bookId || a.chapter - b.chapter || a.verse - b.verse);
  return rows;
}

function insertTranslation(insertVerse, insertWord, counter, code, rows, insertRed, source) {
  let count = 0;
  let redCount = 0;
  let wordCount = 0;
  let taggedCount = 0;
  for (const row of rows) {
    const verseId = counter.id++;
    insertVerse.run(verseId, code, row.bookId, row.chapter, row.verse, row.text);
    count++;
    if (row.words?.length && insertWord) {
      for (const [i, w] of row.words.entries()) {
        insertWord.run(
          verseId,
          w.position ?? i,
          w.word,
          w.strongs_number ?? null,
          code,
          w.char_start ?? null,
          w.char_end ?? null
        );
        wordCount++;
        if (w.strongs_number) taggedCount++;
      }
    }
    if (row.redSpans?.length && insertRed) {
      const whole = row.redDegraded || isWholeVerse(row.redSpans, row.text.length);
      insertRed.run(
        code,
        row.bookId,
        row.chapter,
        row.verse,
        whole ? null : encodeSpans(row.redSpans),
        source,
        whole ? 'verse' : 'span'
      );
      redCount++;
    }
  }
  console.log(
    `${code} verses: ${count}` +
      (wordCount ? ` (words: ${wordCount}, Strong's-tagged: ${taggedCount})` : '') +
      (redCount ? ` — red-letter verses: ${redCount}` : '')
  );
  return count;
}

function main() {
  fs.mkdirSync(bibleDir, { recursive: true });

  const webPath = path.join(sourceDir, 'eng-web.usfx.xml');
  if (!fs.existsSync(webPath)) {
    console.error('Missing raw/bible/eng-web.usfx.xml — run `npm run fetch:bible-sources` first.');
    process.exit(1);
  }

  // Build to a sibling file and rename at the end. Dropping the real database
  // first meant a mid-build failure left no bible.db at all -- and nothing
  // downstream can run without one, since build-study-db.mjs reads it. It also
  // lets the build finish while something else still holds the old file open.
  const tmpPath = `${outPath}.tmp`;
  if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);

  const db = new Database(tmpPath);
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
    -- Words of Christ. One row only for verses that contain any, so the table
    -- stays a rounding error against the verses table. WITHOUT ROWID because
    -- IS the lookup — no second index, no duplicated key data.
    CREATE TABLE red_letter_spans (
      translation TEXT NOT NULL,
      book_id INTEGER NOT NULL,
      chapter INTEGER NOT NULL,
      verse INTEGER NOT NULL,
      -- NULL means the entire verse is red (the majority case, stored free).
      -- Otherwise "start-end" pairs, comma separated, half-open, against the
      -- normalized text stored in verses.text.
      spans TEXT,
      -- Where the markup came from, e.g. 'usfx:wj', 'osis:q-jesus', 'usfm:wj'.
      source TEXT NOT NULL,
      -- 'span' when offsets are exact, 'verse' when only whole-verse is known.
      mode TEXT NOT NULL,
      PRIMARY KEY (translation, book_id, chapter, verse)
    ) WITHOUT ROWID;
    -- sort_key and letter are the transliteration folded to plain ASCII, done
    -- here so the Words browse never has to. Sorting 14,197 entries in the app
    -- meant ~200,000 NFD normalisations on the JS thread every time the screen
    -- opened, which is what made it stall.
    CREATE TABLE strongs (
      number TEXT PRIMARY KEY,
      lemma TEXT,
      transliteration TEXT,
      definition TEXT,
      language TEXT,
      sort_key TEXT NOT NULL DEFAULT '',
      letter TEXT NOT NULL DEFAULT '#'
    );
    CREATE INDEX idx_strongs_browse ON strongs(sort_key, number);
    -- Per-word Strong's tags. Annotation over verses.text, not a second copy of
    -- it: char_start/char_end are a half-open range into that verse's text, the
    -- same representation red_letter_spans uses. Keeping a separate token stream
    -- is what let BSB's text and tagging drift apart unnoticed, and what made the
    -- renderer prefer a stream that carried no red-letter.
    --
    -- The translation column is redundant with verse_id (verses.id determines
    -- it) but is carried anyway: every hot query filters on it, and without the
    -- column that meant joining verses purely to discriminate -- which is why the
    -- occurrence count in queries.ts ended up with no translation filter at all.
    -- WITHOUT ROWID: the table is nothing but its primary key plus payload,
    -- and is only ever read by that key or by the strongs index. Keeping the
    -- rowid stored (verse_id, position) a second time in an implicit index,
    -- which measured 22.2 MB on its own. Net saving after the strongs index
    -- widens to carry the full key: 18.2 MB.
    CREATE TABLE verse_words (
      verse_id INTEGER NOT NULL,
      position INTEGER NOT NULL,
      word TEXT NOT NULL,
      strongs_number TEXT,
      translation TEXT NOT NULL,
      char_start INTEGER,
      char_end INTEGER,
      PRIMARY KEY (verse_id, position)
    ) WITHOUT ROWID;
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
    `INSERT INTO verse_words
       (verse_id, position, word, strongs_number, translation, char_start, char_end)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const insertRed = db.prepare(
    `INSERT OR REPLACE INTO red_letter_spans
       (translation, book_id, chapter, verse, spans, source, mode)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const insertMany = db.transaction(() => {
    for (const b of BOOKS) insertBook.run(...b);

    const counter = { id: 1 };

    // WEB now comes from eBible's USFX rather than the 2012 getbible JSON
    // snapshot: the JSON carries no <wj> markup, and its text predates a
    // decade of corrections (Genesis 2:22 was missing a word).
    insertTranslation(
      insertVerse,
      null,
      counter,
      'WEB',
      parseUsfx(webPath),
      insertRed,
      'usfx:wj'
    );

    const webbePath = path.join(sourceDir, 'eng-gb-webbe.usfx.xml');
    if (fs.existsSync(webbePath)) {
      insertTranslation(
        insertVerse,
        null,
        counter,
        'WEBBE',
        parseUsfx(webbePath),
        insertRed,
        'usfx:wj'
      );
    } else {
      console.warn('eng-gb-webbe.usfx.xml missing — skipping WEBBE');
    }

    const bsbUsjDir = path.join(root, 'raw', 'bsb', 'full_strongs_usj');
    if (fs.existsSync(bsbUsjDir)) {
      const bsbRows = parseBsbUsj(bsbUsjDir);

      // Text and tagging both come from the USJ now, so the USFM edition is
      // used purely as a red-letter donor. Both are release v5.4, so the
      // editions should agree far more often than when the text came from the
      // older USFX snapshot -- watch the `exact` count below. Spans are still
      // lifted only where the text matches, with the rest re-located by
      // content or dropped: worst case is a verse missing red, never red ink
      // on the wrong words.
      const bsbWj = parseUsfmWithWj(path.join(sourceDir, 'bsb_usfm'));
      let lifted = 0;
      let realigned = 0;
      let dropped = 0;
      if (bsbWj.size) {
        for (const row of bsbRows) {
          const donor = bsbWj.get(`${row.bookId}.${row.chapter}.${row.verse}`);
          if (!donor?.redSpans?.length) continue;

          if (donor.text === row.text && !donor.redDegraded) {
            row.redSpans = donor.redSpans;
            lifted++;
            continue;
          }

          // Text differs, so the donor's offsets don't apply. Re-locate each
          // red passage by its content instead: take the words the donor marked
          // and find them in this edition's text. Only accept a unique match.
          const remapped = realignSpansByContent(donor, row.text);
          if (remapped) {
            row.redSpans = remapped;
            realigned++;
            continue;
          }

          // Deliberately give up rather than mark the whole verse. BSB
          // John 1:38 is the reason: it contains one short line of Jesus
          // surrounded by narrative and the disciples' own words, so a
          // whole-verse fallback would print all of it as Christ's speech.
          // Missing red is a smaller error than misattributed red.
          dropped++;
        }
        console.log(
          `BSB red-letter: ${lifted} exact, ${realigned} realigned by content, ${dropped} skipped`
        );
      } else {
        console.warn('raw/bible/bsb_usfm missing — BSB ships without red-letter');
      }

      insertTranslation(
        insertVerse,
        insertWord,
        counter,
        'BSB',
        bsbRows,
        insertRed,
        'usfm:wj'
      );
    } else {
      console.warn('raw/bsb/full_strongs_usj missing — skipping BSB');
    }

    const asvPath = path.join(sourceDir, 'eng-asv.zefania.xml');
    if (fs.existsSync(asvPath)) {
      // ASV has no machine-readable words-of-Christ source, and deriving it
      // from WEB would mean showing one translation's editorial decisions
      // inside another. Ships as mode 'none'.
      insertTranslation(insertVerse, null, counter, 'ASV', parseZefania(asvPath));
    } else {
      console.warn('eng-asv.zefania.xml missing — skipping ASV');
    }

    // KJV comes from CrossWire's own module, which is the only public-domain
    // KJV carrying per-word Strong's tagging. Text, tagging and red-letter are
    // all read from that one file: the tags describe *its* wording, and
    // aligning them onto the eBible edition we shipped before would have meant
    // guessing — the same mistake that left BSB's tagging scrambled.
    //
    // Its red-letter is a container <q who="Jesus">…</q> spanning up to 48
    // verses, not eBible's per-verse milestone pair, so parseOsis cannot read
    // it; parseCrossWireOsis tracks the depth across verse boundaries instead.
    const kjvPath = path.join(sourceDir, 'eng-kjv-crosswire.osis.xml');
    if (fs.existsSync(kjvPath)) {
      insertTranslation(
        insertVerse,
        insertWord,
        counter,
        'KJV',
        parseCrossWireOsis(fs.readFileSync(kjvPath, 'utf8')),
        insertRed,
        'osis:q-jesus'
      );
    } else {
      console.warn('eng-kjv-crosswire.osis.xml missing — skipping KJV');
    }

    const hebrew = parseStrongsJs(path.join(sourceDir, 'strongs-hebrew.json'), 'hebrew');
    const greek = parseStrongsJs(path.join(sourceDir, 'strongs-greek.json'), 'greek');
    const insertStrongs = db.prepare(
      `INSERT OR REPLACE INTO strongs
         (number, lemma, transliteration, definition, language, sort_key, letter)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of [...hebrew, ...greek]) {
      const sortKey = foldTransliteration(row.transliteration);
      const first = sortKey.charAt(0);
      const letter = first >= 'a' && first <= 'z' ? first.toUpperCase() : '#';
      insertStrongs.run(
        row.number,
        row.lemma,
        row.transliteration,
        row.definition,
        row.language,
        sortKey,
        letter
      );
    }
    console.log(`Strong's entries: ${hebrew.length + greek.length}`);

    const insertXref = db.prepare(
      `INSERT INTO cross_references (from_book, from_chapter, from_verse, to_book, to_chapter, to_verse_start, to_verse_end, votes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const row of CROSS_REFS) insertXref.run(...row);
    console.log(`Cross-refs: ${CROSS_REFS.length}`);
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
    CREATE INDEX idx_verse_words_strongs ON verse_words(strongs_number, translation);
    CREATE INDEX idx_verses_lookup ON verses(translation, book_id, chapter, verse);
  `);

  verifyBuild(db);
  db.close();

  const sizeMb = (fs.statSync(tmpPath).size / (1024 * 1024)).toFixed(2);
  try {
    if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    fs.renameSync(tmpPath, outPath);
    console.log(`Wrote ${outPath} (${sizeMb} MB)`);
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') {
      console.error(
        `\nBuild finished (${sizeMb} MB) but ${path.basename(outPath)} is open in another ` +
          `process, so it could not be replaced.\nThe new database is at ${tmpPath} — close ` +
          `whatever holds the old one and rename it into place.`
      );
      process.exitCode = 1;
      return;
    }
    throw err;
  }
}

/**
 * Read the finished database back and refuse to ship a broken one.
 *
 * The spot-checks matter more than everything above them. BSB shipped scrambled
 * tagging for the life of the feature while every structural check passed:
 * 630,012 tags, zero unresolved, 100% of verses re-spelling correctly from
 * their token stream — and "God" in Genesis 1:1 tagged H8064, "heavens".
 * Only a table of pairings somebody actually looked up catches that.
 */
function verifyBuild(db) {
  const problems = [];
  const check = (label, sql, want = 0) => {
    const got = db.prepare(sql).get().c;
    const ok = got === want;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}: ${got.toLocaleString()}`);
    if (!ok) problems.push(`${label} = ${got}, expected ${want}`);
  };

  console.log('\nVerifying…');
  check('orphan verse_words', `SELECT COUNT(*) c FROM verse_words vw
      LEFT JOIN verses v ON v.id = vw.verse_id WHERE v.id IS NULL`);
  check('translation skew', `SELECT COUNT(*) c FROM verse_words vw
      JOIN verses v ON v.id = vw.verse_id WHERE vw.translation <> v.translation`);
  check("malformed Strong's numbers", `SELECT COUNT(*) c FROM verse_words
      WHERE strongs_number IS NOT NULL AND strongs_number NOT GLOB '[HG]*'`);
  check('tags with no lexicon entry', `SELECT COUNT(*) c FROM verse_words vw
      LEFT JOIN strongs s ON s.number = vw.strongs_number
      WHERE vw.strongs_number IS NOT NULL AND s.number IS NULL`);
  check('punctuation-only tokens', `SELECT COUNT(*) c FROM verse_words
      WHERE word NOT GLOB '*[A-Za-z0-9]*'`);
  check('char offsets that do not match their word', `SELECT COUNT(*) c
      FROM verse_words vw JOIN verses v ON v.id = vw.verse_id
      WHERE vw.char_start IS NOT NULL
        AND SUBSTR(v.text, vw.char_start + 1, vw.char_end - vw.char_start) <> vw.word`);
  check('unexpected tagged translations', `SELECT COUNT(*) c FROM (
      SELECT DISTINCT translation t FROM verse_words) WHERE t NOT IN ('BSB','KJV')`);

  for (const [tr, expected] of [['KJV', 31102], ['BSB', 31086]]) {
    const got = db.prepare('SELECT COUNT(*) c FROM verses WHERE translation = ?').get(tr).c;
    const ok = got === expected;
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${tr} verses: ${got.toLocaleString()}`);
    if (!ok) problems.push(`${tr} verse count ${got}, expected ${expected}`);
  }

  const kjvRed = db
    .prepare(`SELECT COUNT(*) c FROM red_letter_spans WHERE translation = 'KJV'`)
    .get().c;
  console.log(`  ${kjvRed >= 2000 ? 'ok  ' : 'FAIL'} KJV red-letter verses: ${kjvRed.toLocaleString()}`);
  if (kjvRed < 2000) problems.push(`KJV red-letter ${kjvRed}, expected >= 2000`);

  // Hand-verified pairings. Per translation, because the KJV says "charity
  // suffereth long" where BSB says "love is patient" — the same Greek, a
  // different English word, and a shared table would fail on the wording.
  const SPOT = {
    BSB: [[1, 1, 1, 'God', 'H430'], [1, 1, 1, 'created', 'H1254'], [43, 3, 16, 'loved', 'G25'],
          [43, 3, 16, 'world', 'G2889'], [43, 1, 1, 'Word', 'G3056'], [19, 23, 1, 'LORD', 'H3068'],
          [19, 23, 1, 'shepherd', 'H7462'], [46, 13, 4, 'patient', 'G3114']],
    KJV: [[1, 1, 1, 'God', 'H430'], [1, 1, 1, 'created', 'H1254'], [43, 3, 16, 'loved', 'G25'],
          [43, 3, 16, 'world', 'G2889'], [43, 1, 1, 'Word', 'G3056'], [19, 23, 1, 'Lord', 'H3068'],
          [19, 23, 1, 'shepherd', 'H7462'], [46, 13, 4, 'suffereth', 'G3114'],
          [46, 13, 4, 'Charity', 'G26']],
  };
  const lookup = db.prepare(`SELECT vw.strongs_number n FROM verse_words vw
      JOIN verses v ON v.id = vw.verse_id
     WHERE v.translation = ? AND v.book_id = ? AND v.chapter = ? AND v.verse = ?
       AND LOWER(vw.word) = LOWER(?)`);
  for (const [tr, pairs] of Object.entries(SPOT)) {
    for (const [book, chapter, verse, word, want] of pairs) {
      const got = lookup.all(tr, book, chapter, verse, word).map((r) => r.n);
      const ok = got.includes(want);
      console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${tr} ${word} = ${want}${ok ? '' : ` (got ${got.join('/') || 'no such word'})`}`);
      if (!ok) problems.push(`${tr} ${word} expected ${want}, got ${got.join('/') || 'nothing'}`);
    }
  }

  const integrity = db.pragma('integrity_check', { simple: true });
  console.log(`  ${integrity === 'ok' ? 'ok  ' : 'FAIL'} integrity_check: ${integrity}`);
  if (integrity !== 'ok') problems.push(`integrity_check ${integrity}`);

  if (problems.length) {
    throw new Error(`Refusing to ship a broken database:\n  - ${problems.join('\n  - ')}`);
  }
  console.log('  all checks passed');
}

main();
