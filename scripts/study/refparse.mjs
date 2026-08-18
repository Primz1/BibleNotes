/**
 * Nave's Topical Bible reference grammar — pure parsing, no I/O.
 *
 * The concept this ports is the one already proven in
 * `src/features/transcription/scanTranscript.ts` for sermon audio: a rolling
 * "last book named" carried left-to-right, updated on an explicit mention,
 * inherited by anything bare. The code itself isn't reusable — that module
 * parses spoken number words out of free speech, and this parses a
 * structured citation index — but the carry-over *state machine* is the same
 * shape, and getting it right is the point of this file.
 *
 * Kept free of bible.db and file I/O so every rule below can be checked
 * against the spec's own examples without a database. Bounds validation
 * against real verse counts happens one layer up, in build-study-db.mjs —
 * the same split `scanTranscript.ts` / `detectReferences.ts` use.
 */

/**
 * One resolved reference.
 * @typedef {{
 *   bookToken: string,
 *   chapter: number,
 *   verseStart: number | null,
 *   verseEnd: number | null,
 *   isWholeChapter: boolean,
 *   inheritedBook: boolean,
 *   sourceRef: string,
 * }} SubEntryRef
 */

/**
 * Split one CSV entry field into its dash-prefixed sub-entry lines.
 * Every line in this corpus starts with '-' once indentation is trimmed —
 * verified by scanning the whole file before writing this parser.
 */
export function splitSubEntries(entryText) {
  return entryText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => (l.startsWith('-') ? l.slice(1).trim() : l));
}

/** Bare "See TARGET" pointer — no digits anywhere, the whole line is a name. */
const SEE_RE = /^See\s+([A-Za-z][A-Za-z,.\-'\s]*)$/;

/**
 * Find where the reference run starts inside a sub-entry line.
 *
 * Book tokens are matched against the exact, enumerated set (never a loose
 * "any uppercase word" regex) — during enumeration, a loose match caught
 * English words like "GEZER" immediately before an unrelated digit-prefixed
 * book. Requiring an exact token from `bookTokens` plus whitespace plus a
 * digit is what keeps labels like "Also called ACHBOR 2KI 22:12" splitting
 * at "2KI", not at "ACHBOR".
 */
function findRefRunStart(line, bookTokens) {
  // Longest tokens first, so "1JHN" is tried before a hypothetical shorter
  // prefix could match instead.
  const sorted = [...bookTokens].sort((a, b) => b.length - a.length);
  const pattern = sorted.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`\\b(${pattern})\\s+\\d`, 'g');
  const m = re.exec(line);
  return m ? m.index : -1;
}

/**
 * Parse the verse portion after a ':' — a comma-separated list where each
 * item is a single verse or a dash range. "2,3" is two refs; "16-20" is one
 * range. This is the expansion the spec calls for: lists explode, ranges do
 * not.
 */
function parseVerseList(str) {
  const out = [];
  for (const part of str.split(',')) {
    const p = part.trim();
    if (!p) continue;
    const range = p.match(/^(\d+)\s*-\s*(\d+)$/);
    if (range) {
      out.push({ start: Number(range[1]), end: Number(range[2]) });
      continue;
    }
    const single = p.match(/^(\d+)$/);
    if (single) {
      out.push({ start: Number(single[1]), end: null });
      continue;
    }
    return null; // caller logs the whole chunk as unparsed
  }
  return out;
}

/**
 * Parse one ';'-separated chunk against the grammar table in the spec:
 * explicit book+chapter[:verses], explicit whole-chapter, or either shape
 * with the book inherited from `lastBook`.
 */
function parseChunk(chunk, bookTokens, lastBook) {
  const rawTrimmed = chunk.trim();
  if (!rawTrimmed) return { refs: [], unparsed: null, nextBook: lastBook };

  // "with 22:6-19" / "with 1CO 10:7" is Nave's own "compare with" marker on a
  // genuine reference — 537 occurrences in the corpus, none of them prose.
  // Stripped before the normal grammar runs; `sourceRef` on the resulting ref
  // keeps the original "with ..." text so the marker isn't lost from the audit
  // trail, only from the part that has to match the citation grammar.
  const withMatch = rawTrimmed.match(/^with\s+(.+)$/i);
  const trimmed = withMatch ? withMatch[1].trim() : rawTrimmed;
  const sourceRef = rawTrimmed;

  // Explicit book first — try the longest tokens first so "1JHN" beats any
  // shorter token that happens to prefix it.
  const sorted = [...bookTokens].sort((a, b) => b.length - a.length);
  for (const tok of sorted) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^${escaped}\\s+(\\d+)(?::(.+))?$`);
    const m = trimmed.match(re);
    if (!m) continue;
    const chapter = Number(m[1]);
    if (m[2] == null) {
      return {
        refs: [
          {
            bookToken: tok, chapter, verseStart: null, verseEnd: null,
            isWholeChapter: true, inheritedBook: false, sourceRef,
          },
        ],
        unparsed: null,
        nextBook: tok,
      };
    }
    const verses = parseVerseList(m[2]);
    if (verses === null) return { refs: [], unparsed: sourceRef, nextBook: lastBook };
    return {
      refs: verses.map((v) => ({
        bookToken: tok, chapter, verseStart: v.start, verseEnd: v.end,
        isWholeChapter: false, inheritedBook: false, sourceRef,
      })),
      unparsed: null,
      nextBook: tok,
    };
  }

  // Bare chapter[:verses] — inherits lastBook. No book to inherit means this
  // chunk cannot be resolved; the caller logs it rather than guessing.
  if (lastBook == null) {
    return { refs: [], unparsed: `${sourceRef} (no book to inherit)`, nextBook: lastBook };
  }
  const bareWithVerse = trimmed.match(/^(\d+):(.+)$/);
  if (bareWithVerse) {
    const chapter = Number(bareWithVerse[1]);
    const verses = parseVerseList(bareWithVerse[2]);
    if (verses === null) return { refs: [], unparsed: sourceRef, nextBook: lastBook };
    return {
      refs: verses.map((v) => ({
        bookToken: lastBook, chapter, verseStart: v.start, verseEnd: v.end,
        isWholeChapter: false, inheritedBook: true, sourceRef,
      })),
      unparsed: null,
      nextBook: lastBook,
    };
  }
  const bareChapterOnly = trimmed.match(/^(\d+)$/);
  if (bareChapterOnly) {
    return {
      refs: [
        {
          bookToken: lastBook, chapter: Number(bareChapterOnly[1]),
          verseStart: null, verseEnd: null, isWholeChapter: true,
          inheritedBook: true, sourceRef,
        },
      ],
      unparsed: null,
      nextBook: lastBook,
    };
  }

  return { refs: [], unparsed: sourceRef, nextBook: lastBook };
}

/**
 * Parse one sub-entry line into a label, resolved refs, an optional "See"
 * pointer, and any chunks that didn't fit the grammar. Nothing is ever
 * dropped — everything unparseable comes back in `unparsed`.
 */
export function parseSubEntryLine(line, bookTokens) {
  const seeMatch = line.match(SEE_RE);
  if (seeMatch) {
    return { label: null, seeTarget: seeMatch[1].trim(), refs: [], unparsed: [] };
  }

  const startIdx = findRefRunStart(line, bookTokens);
  if (startIdx === -1) {
    // No recognisable book token at all — the whole line is unparsed rather
    // than silently discarded.
    return { label: line, seeTarget: null, refs: [], unparsed: [line] };
  }

  const label = line.slice(0, startIdx).trim() || null;
  const refRun = line.slice(startIdx).trim();

  const refs = [];
  const unparsed = [];
  let lastBook = null;
  // ';' is the grammar's normal chunk separator, but some list-style entries
  // (e.g. PROPHECY's Messianic-passages list) use a period as a second
  // delimiter between citation groups: "JHN 19:28,29. PSA 69:25; 109:8".
  // Without splitting on it too, that whole run reads as one malformed chunk
  // — it fails to parse, and crucially `lastBook` never advances past PSA,
  // so a later bare "109:8" silently inherits a stale book from several
  // citations earlier. Splitting on '. ' as well costs nothing for the
  // ordinary case, since a period never legitimately appears inside a single
  // citation token.
  for (const chunk of refRun.split(/;|\.\s+/)) {
    const result = parseChunk(chunk, bookTokens, lastBook);
    refs.push(...result.refs);
    if (result.unparsed) unparsed.push(result.unparsed);
    lastBook = result.nextBook;
  }

  return { label, seeTarget: null, refs, unparsed };
}

// ---------------------------------------------------------------------------
// Self-test — run directly with `node scripts/study/refparse.mjs`. Every case
// is drawn from the spec's own worked examples or the real CSV.
// ---------------------------------------------------------------------------
import { pathToFileURL } from 'node:url';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const TOKENS = new Set([
    'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA',
    '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST', 'JOB', 'PSA', 'PRO',
    'ECC', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA',
    'JON', 'MIC', 'NAM', 'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL', 'MAT', 'MRK',
    'LUK', 'JHN', 'ACT', 'ROM', '1CO', '2CO', 'GAL', 'EPH', 'PHP', 'COL',
    '1TH', '2TH', '1TI', '2TI', 'TIT', 'PHM', 'HEB', 'JAS', '1PE', '2PE',
    '1JN', '2JN', '3JN', '1JHN', 'Jude', 'So', 'REV',
  ]);

  let pass = 0;
  let fail = 0;
  const check = (name, actual, expected) => {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a === e) {
      pass++;
    } else {
      fail++;
      console.error(`FAIL ${name}\n  expected ${e}\n  actual   ${a}`);
    }
  };

  // Spec §4 worked example: book-only carry-over, chapter always explicit.
  {
    const r = parseSubEntryLine(
      'Lineage of EXO 6:16-20; JOS 21:4,10; 1CH 6:2,3; 23:13',
      TOKENS
    );
    check('label', r.label, 'Lineage of');
    check('carry-over ref count', r.refs.length, 6); // EXO range(1) + JOS(2) + 1CH(2) + carry(1)
    const last = r.refs[r.refs.length - 1];
    check('AARON 23:13 book', last.bookToken, '1CH');
    check('AARON 23:13 chapter (not 6)', last.chapter, 23);
    check('AARON 23:13 verse', last.verseStart, 13);
    check('AARON 23:13 inherited', last.inheritedBook, true);
  }

  // Whole-chapter carry-over: "NUM 17; 18:1" — 18:1 inherits NUM.
  {
    const r = parseSubEntryLine('Priesthood of NUM 17; 18:1', TOKENS);
    check('NUM 17 whole chapter', r.refs[0], {
      bookToken: 'NUM', chapter: 17, verseStart: null, verseEnd: null,
      isWholeChapter: true, inheritedBook: false, sourceRef: 'NUM 17',
    });
    check('18:1 inherits NUM', r.refs[1].bookToken, 'NUM');
    check('18:1 not whole chapter', r.refs[1].isWholeChapter, false);
  }

  // Trailing bare chapter carries the book and is a whole chapter.
  {
    const r = parseSubEntryLine('Descendants of EXO 6:23,25; 1CH 6:3-15,50-53; 24', TOKENS);
    const last = r.refs[r.refs.length - 1];
    check('trailing 24 book', last.bookToken, '1CH');
    check('trailing 24 whole chapter', last.isWholeChapter, true);
    check('trailing 24 inherited', last.inheritedBook, true);
  }

  // Pure "See" pointer — no verse refs, routes to seeTarget.
  {
    const r = parseSubEntryLine('See PRIEST, HIGH', TOKENS);
    check('see target', r.seeTarget, 'PRIEST, HIGH');
    check('see has no refs', r.refs.length, 0);
  }

  // A descriptive line that merely contains an all-caps name is NOT a See
  // pointer and must still resolve its real reference.
  {
    const r = parseSubEntryLine('Also called ACHBOR 2KI 22:12', TOKENS);
    check('not mistaken for See', r.seeTarget, null);
    check('label includes the name', r.label, 'Also called ACHBOR');
    check('resolves 2KI', r.refs[0]?.bookToken, '2KI');
  }

  // Numbered sub-entry: the ordinal stays part of the label.
  {
    const r = parseSubEntryLine('2. A Levitical city JOS 21:30; 1CH 6:74', TOKENS);
    check('numbered label', r.label, '2. A Levitical city');
    check('numbered refs', r.refs.length, 2);
  }

  // Jude cited as a full word — must not require a 3-letter code.
  {
    const r = parseSubEntryLine('General scriptures concerning Jude 1:8-13', TOKENS);
    check('Jude resolves', r.refs[0]?.bookToken, 'Jude');
    check('Jude range', [r.refs[0]?.verseStart, r.refs[0]?.verseEnd], [8, 13]);
  }

  // Regression: a period between citation groups must not let a later bare
  // reference inherit a stale book from before the period. Real line from
  // PROPHECY's Messianic-passages list — 109:8 must land on PSA, not LUK.
  {
    const r = parseSubEntryLine(
      'JHN 19:28,29. PSA 69:25; 109:8; with ACT 1:20',
      TOKENS
    );
    const ref109 = r.refs.find((x) => x.chapter === 109 && x.verseStart === 8);
    check('109:8 lands on PSA, not a stale earlier book', ref109?.bookToken, 'PSA');
  }

  // "with" cross-reference marker: strips, resolves normally, keeps the
  // original text as the audit trail.
  {
    const r = parseSubEntryLine(
      'Escapes to David from the vengeance of Saul 1SA 22:20-23; with 22:6-19',
      TOKENS
    );
    const withRef = r.refs[r.refs.length - 1];
    check('with-ref book (inherited)', withRef.bookToken, '1SA');
    check('with-ref chapter', withRef.chapter, 22);
    check('with-ref range', [withRef.verseStart, withRef.verseEnd], [6, 19]);
    check('with-ref keeps marker in sourceRef', withRef.sourceRef, 'with 22:6-19');
  }
  {
    const r = parseSubEntryLine('Thrust out of office by Solomon 1KI 2:26,27; with 1SA 2:31-35', TOKENS);
    const withRef = r.refs[r.refs.length - 1];
    check('with-ref explicit book', withRef.bookToken, '1SA');
    check('with-ref explicit not inherited', withRef.inheritedBook, false);
  }

  // Song of Solomon cited as "So", mixed case, not a 3-letter code.
  {
    const r = parseSubEntryLine('A mountain mentioned in So 4:8', TOKENS);
    check('So resolves', r.refs[0]?.bookToken, 'So');
    check('So verse', r.refs[0]?.verseStart, 8);
  }

  // A bare leading token with nothing to inherit is logged, not guessed.
  {
    const r = parseSubEntryLine('Some odd case 3:16', new Set(['GEN']));
    check('no book to inherit -> unparsed, not dropped', r.unparsed.length, 1);
    check('no refs invented', r.refs.length, 0);
  }

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exitCode = 1;
}
