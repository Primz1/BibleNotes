/**
 * CrossWire KJV OSIS → verse text, Strong's-tagged words, and red-letter spans.
 *
 * All three come from this one file on purpose. The KJV we shipped before
 * (eBible's eng-kjv.osis.xml) carries no word tagging at all — zero <w>
 * elements — so tagging it would have meant aligning CrossWire's tags onto a
 * different digitization by guesswork. That is precisely how BSB's tagging got
 * scrambled. Tags describe the words of the edition they came from.
 *
 * ## Two things about this markup that are easy to get wrong
 *
 * **Multiple lemmas per element.** 18,107 <w> elements carry more than one
 * `strong:` token, and taking the first is wrong 87.1% of the time — it is the
 * Greek article G3588 in 15,758 of those cases. Genesis 1:1 has
 * `<w lemma="strong:H0853 strong:H01254">created</w>`, where H853 is the
 * untranslatable object marker אֵת and H1254 (bara) is the actual verb. The
 * numbers are ordered to match the original-language words, so the trailing
 * ones are the content words. See `assignLemmas`.
 *
 * **Red-letter is a container here, not a milestone.** eBible uses
 * `<q who="Jesus" sID/>…<q eID/>`; CrossWire wraps `<q who="Jesus">…</q>`, and
 * a single element spans up to 48 verses. Depth has to be tracked across verse
 * boundaries or all but the first verse of every discourse loses its red.
 */

/** Protestant canon OSIS book ids → 1..66. */
const OSIS_BOOK_IDS = {
  Gen: 1, Exod: 2, Lev: 3, Num: 4, Deut: 5, Josh: 6, Judg: 7, Ruth: 8,
  '1Sam': 9, '2Sam': 10, '1Kgs': 11, '2Kgs': 12, '1Chr': 13, '2Chr': 14,
  Ezra: 15, Neh: 16, Esth: 17, Job: 18, Ps: 19, Prov: 20, Eccl: 21, Song: 22,
  Isa: 23, Jer: 24, Lam: 25, Ezek: 26, Dan: 27, Hos: 28, Joel: 29, Amos: 30,
  Obad: 31, Jonah: 32, Mic: 33, Nah: 34, Hab: 35, Zeph: 36, Hag: 37, Zech: 38,
  Mal: 39, Matt: 40, Mark: 41, Luke: 42, John: 43, Acts: 44, Rom: 45,
  '1Cor': 46, '2Cor': 47, Gal: 48, Eph: 49, Phil: 50, Col: 51, '1Thess': 52,
  '2Thess': 53, '1Tim': 54, '2Tim': 55, Titus: 56, Phlm: 57, Heb: 58, Jas: 59,
  '1Pet': 60, '2Pet': 61, '1John': 62, '2John': 63, '3John': 64, Jude: 65, Rev: 66,
};

function decodeEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

/** Strip zero padding and uppercase. `strong:H01870` → `H1870`. */
export function normalizeStrongs(token) {
  const m = /^(?:strong:)?([HGhg])0*(\d+)$/.exec(String(token ?? '').trim());
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : null;
}

/**
 * Map each English word of a span to a Strong's number.
 *
 * Validated against all five spot-check verses (13/13 pairings) before any of
 * this was wired into the build.
 */
export function assignLemmas(nums, words) {
  if (!nums.length) return words.map(() => null);
  if (nums.length === 1) return words.map(() => nums[0]);
  // "the world" ← [G3588, G2889]: they line up one-to-one.
  if (nums.length === words.length) return nums.slice();
  // "created" ← [H853, H1254]: leading particles have no English of their own,
  // so the trailing numbers are the ones that reached the page.
  if (nums.length > words.length) return nums.slice(nums.length - words.length);
  // Fewer numbers than words: the last one covers the overflow.
  return words.map((_, i) => nums[Math.min(i, nums.length - 1)]);
}

const CLOSING = /^[,.;:!?)\]}'"’”]/;
/** Real words carry at least one letter or digit; the rest is punctuation. */
const HAS_ALNUM = /[A-Za-z0-9]/;

/**
 * Parse the whole OSIS document into verse rows.
 *
 * Returns `{ bookId, chapter, verse, text, words, redSpans, redDegraded }`,
 * matching what `insertTranslation` in build-bible-db.mjs expects. `words`
 * carry `char_start`/`char_end` into `text`.
 */
export function parseCrossWireOsis(xml) {
  const verses = [];

  /** @type {null | {bookId:number,chapter:number,verse:number,text:string,words:object[],marks:object[]}} */
  let cur = null;
  let qDepth = 0;
  let noteDepth = 0;
  /** Open <w> being accumulated: its lemmas plus the text seen so far. */
  let openW = null;

  const startVerse = (osisID) => {
    const [book, ch, vs] = String(osisID).split('.');
    const bookId = OSIS_BOOK_IDS[book];
    if (!bookId) return null;
    return {
      bookId,
      chapter: Number(ch),
      verse: Number(vs),
      text: '',
      words: [],
      // A <q> already open when the verse starts means it opens at offset 0.
      marks: qDepth > 0 ? [{ at: 0, open: true }] : [],
    };
  };

  const endVerse = () => {
    if (!cur) return;
    if (qDepth > 0) cur.marks.push({ at: cur.text.length, open: false });
    cur.text = cur.text.replace(/\s+$/, '');
    if (cur.text) {
      const spans = [];
      let open = null;
      for (const m of cur.marks) {
        if (m.open && open == null) open = m.at;
        else if (!m.open && open != null) {
          const end = Math.min(m.at, cur.text.length);
          if (end > open) spans.push([open, end]);
          open = null;
        }
      }
      if (open != null && cur.text.length > open) spans.push([open, cur.text.length]);
      verses.push({
        bookId: cur.bookId,
        chapter: cur.chapter,
        verse: cur.verse,
        text: cur.text,
        words: cur.words,
        redSpans: spans.length ? spans : undefined,
        redDegraded: false,
      });
    }
    cur = null;
  };

  const appendPlain = (raw) => {
    if (!cur || noteDepth > 0 || !raw) return;
    let s = raw.replace(/\s+/g, ' ');
    if (!cur.text || /\s$/.test(cur.text)) s = s.replace(/^ +/, '');
    cur.text += s;
  };

  /** Emit one tagged span: one row per English word, offsets into cur.text. */
  const flushW = () => {
    if (!openW) return;
    const { nums, buf } = openW;
    openW = null;
    if (!cur || noteDepth > 0) return;
    const words = decodeEntities(buf).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    if (!words.length) return;
    const assigned = assignLemmas(nums, words);
    for (const [i, word] of words.entries()) {
      if (cur.text && !/\s$/.test(cur.text) && !CLOSING.test(word)) cur.text += ' ';
      const start = cur.text.length;
      cur.text += word;
      // Punctuation stays in the verse but never becomes a tagged token --
      // an underlined, tappable comma is not a word study.
      if (!HAS_ALNUM.test(word)) continue;
      cur.words.push({
        word,
        strongs_number: assigned[i] ?? null,
        char_start: start,
        char_end: cur.text.length,
      });
    }
  };

  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) break;
    if (lt > i) {
      const chunk = xml.slice(i, lt);
      if (openW) openW.buf += chunk;
      else appendPlain(decodeEntities(chunk));
    }
    const gt = xml.indexOf('>', lt);
    if (gt === -1) break;
    const tag = xml.slice(lt + 1, gt);
    const selfClosing = tag.endsWith('/');
    const name = (/^\/?\s*([a-zA-Z][\w:-]*)/.exec(tag) || [])[1] || '';
    const closing = tag.startsWith('/');

    if (name === 'note') {
      if (closing) noteDepth = Math.max(0, noteDepth - 1);
      else if (!selfClosing) noteDepth++;
    } else if (name === 'verse') {
      if (/\bsID=/.test(tag)) {
        endVerse();
        const id = (/osisID="([^"]+)"/.exec(tag) || [])[1];
        cur = id ? startVerse(id) : null;
      } else if (/\beID=/.test(tag)) {
        endVerse();
      }
    } else if (name === 'q') {
      // Container form; milestone <q .../> carries no text and is ignored.
      if (!selfClosing) {
        if (closing) {
          if (qDepth > 0) {
            qDepth--;
            if (qDepth === 0 && cur) cur.marks.push({ at: cur.text.length, open: false });
          }
        } else if (/who="Jesus"/i.test(tag)) {
          if (qDepth === 0 && cur) cur.marks.push({ at: cur.text.length, open: true });
          qDepth++;
        }
      }
    } else if (name === 'w') {
      if (closing) {
        flushW();
      } else if (!selfClosing) {
        // Self-closing <w/> has a lemma but no English — emit nothing.
        const lemma = (/lemma="([^"]*)"/.exec(tag) || [])[1] || '';
        const nums = [];
        for (const t of lemma.split(/\s+/)) {
          const n = normalizeStrongs(t);
          if (n) nums.push(n);
        }
        openW = { nums, buf: '' };
      }
    }
    // Everything else (divineName, transChange, milestone, hi, seg, chapter,
    // div, p, lb, title) contributes only its text, which the plain-run branch
    // above already collects. transChange words therefore render but stay
    // untagged, which is exactly right for the KJV's supplied italics.

    i = gt + 1;
  }
  endVerse();

  return verses;
}
