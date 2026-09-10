/**
 * Shared USJ parsing for the BSB build scripts.
 *
 * `textOf` and `extractBookVerses` moved here verbatim from
 * build-interlinear.mjs so build-bible-db.mjs can read the same source. The
 * interlinear build still calls them exactly as before.
 *
 * ## Why bible.db reads the USJ and not the USFX
 *
 * `raw/bible/eng-bsb.usfx.xml` carries `<w s="...">` tags, but they are
 * scrambled: Genesis 1:1 tags "God" as H8064 ("heavens") and H430 (ʼĕlôhîym)
 * appears nowhere in the file. Every one of those tags still resolves to a real
 * lexicon entry, so no structural check catches it — see
 * scripts/verify-strongs-coverage.mjs.
 *
 * The USJ from berean.bible is the authoritative alignment and is already on
 * disk for the interlinear build. It also puts BSB's text, tagging, interlinear
 * and red-letter all on release v5.4; previously only the text was off-cycle.
 */

/** Flatten a USJ node's text content. */
export function textOf(node) {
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
export function extractBookVerses(doc, kind) {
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
        push({ surface: String(c.gloss || '').trim(), gloss: textOf(c.content).trim() });
      } else if (c.type === 'char' && kind === 'w' && c.marker === 'w') {
        push({ strong: String(c.strong || '').trim().toUpperCase() || null, gloss: textOf(c.content).trim() });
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

/* ------------------------------------------------------------------ *
 * Below: what verse_words needs and extractBookVerses does not provide.
 * ------------------------------------------------------------------ */

/**
 * Paragraph markers whose text is apparatus, not Scripture — section headings,
 * Psalm superscriptions, cross-reference lines, book titles.
 *
 * Filtering these took reconstruction fidelity from 88.6% to 92.95%; every
 * remaining difference sampled was genuine BSB revision drift, not a parse bug.
 */
export const SKIP_PARA_MARKERS =
  /^(?:s\d?|r|d|ms\d?|mr|sp|sr|qa|toc\d?|mt\d?|h|ip|cl|imt\d?)$/;

/**
 * Alignment artifacts that are not English words.
 *
 * `-` marks an original-language word with no English rendering (the Hebrew
 * object marker אֵת is the common case). `vvv` is an undocumented alignment
 * marker. `. . .` marks a discontinuous alignment. All three render as literal
 * garbage if passed through — 55,631 of them corpus-wide.
 */
export function isPlaceholderSurface(surface) {
  const s = String(surface ?? '').trim();
  return !s || s === '-' || s === 'vvv' || /^[.\s]+$/.test(s);
}

/**
 * Drop the brackets BSB uses around translator-supplied words, keeping the
 * words themselves. A single span can mix both: `[who is Himself] God`.
 *
 * Braces are the same device by another name -- `{goodbye}` in Genesis 31:28 --
 * and left in place they produce 112 tagged tokens that are literally "{}".
 */
export function stripSupplied(surface) {
  return String(surface ?? '').replace(/[[\]{}]/g, '');
}

/**
 * "(vvv" -- a placeholder glued directly onto opening punctuation, no space
 * between them -- would otherwise survive a whitespace split as one token.
 * Inserting the space lets the placeholder be dropped while the punctuation
 * (real content) is kept. Shared by `expandSpan` and `cleanGlossText`.
 */
const GLUED_OPENING_PLACEHOLDER = /^([([{‘“])(?=(?:vvv|-)(?:\s|$))/;

/**
 * Strip alignment-placeholder tokens (see `isPlaceholderSurface`) out of a
 * gloss string for display, keeping any real words the same span carries —
 * "vvv him" -> "him", ". . . 40,500" -> "40,500". Used by the interlinear
 * build, which (unlike `extractVerseTokens`) keeps one gloss per tagged span
 * rather than splitting it into per-word rows first.
 */
export function cleanGlossText(text) {
  return String(text ?? '')
    .trim()
    .replace(GLUED_OPENING_PLACEHOLDER, '$1 ')
    .split(/\s+/)
    .filter((tok) => !isPlaceholderSurface(tok))
    .join(' ');
}

/**
 * Split one tagged span into per-word rows, all carrying the same number.
 *
 * Half of BSB's tagged spans cover more than one English word (217,239 of
 * 437,591), because one Hebrew or Greek word routinely becomes several English
 * ones. Giving every word in the span the same number means tapping any word of
 * "In the beginning" resolves H7225, which is the honest answer.
 */
export function expandSpan(surface, strongsNumber) {
  if (isPlaceholderSurface(surface)) return [];
  return stripSupplied(surface)
    .replace(GLUED_OPENING_PLACEHOLDER, '$1 ')
    .split(/\s+/)
    .filter(Boolean)
    // The whole-surface check above only catches a span that is *nothing but*
    // a placeholder. One alignment artifact stuck to a real word in the same
    // span — "vvv him", ". . . 40,500" — needs the same check per word too.
    .filter((word) => !isPlaceholderSurface(word))
    .map((word) => ({ word, strongs_number: strongsNumber || null }));
}

/** Normalize a Strong's number: strip padding, uppercase. Returns null if unusable. */
export function normalizeStrongs(raw) {
  const m = /^([HGhg])0*(\d+)$/.exec(String(raw ?? '').trim());
  return m ? `${m[1].toUpperCase()}${Number(m[2])}` : null;
}

/** A token that should not be preceded by a space. */
const CLOSING = /^[,.;:!?)\]}'"’”]/;
/** A token that should not be followed by one. */
const OPENING = /[([{‘“]$/;
/** Real words carry at least one letter or digit; the rest is punctuation. */
const HAS_ALNUM = /[A-Za-z0-9]/;

/**
 * The same alignment artifacts `isPlaceholderSurface` filters out of tagged
 * `w` spans also turn up as free-standing plain text *between* spans — the
 * USJ walks straight past those runs since they carry no `w` tag to check.
 * Matched only as a whole token bounded by whitespace/string edges, or by
 * punctuation that would otherwise glue straight onto it (`. . ..”` is the
 * marker immediately followed by a real sentence-ending `.”`, `. . .— ` by a
 * real dash), so a real sentence-final "." on its own is never caught by this.
 */
const PLAIN_PLACEHOLDER_ADJOINING = /^[,.;:!?)\]}'"’”—–]/;
const PLAIN_PLACEHOLDER = /(^|\s)(?:vvv|-|\.\s\.\s\.)(?=\s|$|[,.;:!?)\]}'"’”—–])/g;

/**
 * Walk a USJ book document into `{ text, words }` per verse, where every word
 * carries a half-open character range into that same text.
 *
 * Storing offsets rather than a second copy of the verse means `verses.text`
 * stays the single source of truth for what a reader sees: red-letter spans,
 * selection underline and tap targets all compose over one string. It also
 * turns any drift between tagging and text into a build-time assertion rather
 * than a silent substitution at render time.
 */
export function extractVerseTokens(doc) {
  /** @type {Map<string, {text: string, words: object[]}>} */
  const verses = new Map();
  let chapter = 0;
  let verse = 0;

  const current = () => {
    if (!chapter || !verse) return null;
    const key = `${chapter}:${verse}`;
    if (!verses.has(key)) verses.set(key, { text: '', words: [] });
    return verses.get(key);
  };

  /**
   * Plain runs between tagged spans carry their own spacing — punctuation,
   * connectives. Whitespace is collapsed as it is appended rather than in a
   * pass at the end: a later rewrite of `text` would shift every character
   * offset already recorded, silently detaching words from the text they index.
   */
  const appendPlain = (raw) => {
    const v = current();
    if (!v || raw == null) return;
    let s = String(raw).replace(/\s+/g, ' ');
    s = s
      .replace(PLAIN_PLACEHOLDER, (match, lead, offset) =>
        // Dropping "vvv"/"-"/". . ." leaves its boundary space behind unless
        // what follows is closing punctuation that needs to sit flush against
        // the word before the marker (". . ..”" -> ".”", not " .”").
        PLAIN_PLACEHOLDER_ADJOINING.test(s.slice(offset + match.length)) ? '' : lead
      )
      .replace(/ {2,}/g, ' ');
    if (!v.text || /\s$/.test(v.text)) s = s.replace(/^ +/, '');
    if (!s) return;
    v.text += s;
  };

  const appendSpan = (surface, strongsNumber) => {
    const v = current();
    if (!v) return;
    for (const { word, strongs_number } of expandSpan(surface, strongsNumber)) {
      if (v.text && !/\s$/.test(v.text) && !CLOSING.test(word) && !OPENING.test(v.text)) {
        v.text += ' ';
      }
      const start = v.text.length;
      v.text += word;
      // Punctuation belongs in the verse but is not a word: a tagged token of
      // "," or "{}" would be an underlined, tappable comma.
      if (!HAS_ALNUM.test(word)) continue;
      v.words.push({ word, strongs_number, char_start: start, char_end: v.text.length });
    }
  };

  /**
   * `emit` false means "this paragraph is apparatus" — a section heading or a
   * Psalm superscription. Its text is suppressed, but it is still walked,
   * because the verse milestone often lives *inside* it: Psalm 23's `\d`
   * superscription carries the `v 1` marker, and the verse text follows in the
   * next paragraph. Skipping the paragraph wholesale drops verse 1 of every
   * Psalm that has a superscription.
   */
  const walkPara = (nodes, emit) => {
    if (!Array.isArray(nodes)) return;
    for (const c of nodes) {
      if (typeof c === 'string') {
        if (emit) appendPlain(c);
        continue;
      }
      if (!c || typeof c !== 'object') continue;
      if (c.type === 'verse') {
        verse = Number(c.number) || 0;
        continue;
      }
      // Footnotes and cross-references are apparatus, not verse text.
      if (c.type === 'note') continue;
      if (c.type === 'char' && c.marker === 'w') {
        if (emit) appendSpan(textOf(c.content).trim(), normalizeStrongs(c.strong));
        continue;
      }
      if (Array.isArray(c.content)) walkPara(c.content, emit);
      else if (emit && c.content != null) appendPlain(textOf(c.content));
    }
  };

  for (const node of doc.content || []) {
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'chapter') {
      chapter = Number(node.number) || 0;
      verse = 0;
      continue;
    }
    if (node.type !== 'para') continue;
    walkPara(node.content, !SKIP_PARA_MARKERS.test(String(node.marker ?? '')));
  }

  // Trailing-only trim. Leading whitespace is already prevented on append, and
  // trimming the front here would shift every recorded offset by one.
  for (const v of verses.values()) v.text = v.text.replace(/\s+$/, '');
  return verses;
}

/**
 * USFM file numbering skips 40, so `41MATBSB…` is book 40, not 41.
 * Getting this wrong reads Acts as John — silent, and catastrophic.
 */
export function bookIdFromUsjFilename(filename) {
  const n = Number(String(filename).slice(0, 2));
  if (!Number.isFinite(n) || n < 1) return null;
  return n <= 39 ? n : n - 1;
}
