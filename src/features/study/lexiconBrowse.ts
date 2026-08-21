import type { StrongsBrowseEntry } from '@/src/database/bible/queries';

/**
 * Alphabetical browse over the Strong's lexicon.
 *
 * The Words screen previously showed 18 hardcoded starter words and nothing
 * else, so a 14,197-entry lexicon looked like a list of eighteen. Everything
 * beyond those was reachable only by typing a word you already knew, or by
 * tapping a word while reading.
 *
 * Entries sort by transliteration rather than by Strong's number, because
 * "châsâh" is what a reader recognises and "H2620" is not.
 */

/**
 * Reduce a transliteration to plain letters for sorting and bucketing.
 *
 * This is load-bearing, not cosmetic: 871 Hebrew transliterations begin with ʼ
 * (aleph) and 639 with ʻ (ayin), and a further large set carries circumflexes
 * and breves — `ʼÎyʻezrîy`, `Rôʼêh`, `mᵉlal`. Bucketing on the raw first
 * character would file 1,510 entries under "#" and scatter the rest, so the
 * marks are stripped and the word is filed under the letter a reader would
 * look for: ʼÎyʻezrîy → I, Rôʼêh → R, mᵉlal → M.
 */
export function foldTransliteration(value: string | null | undefined): string {
  return String(value ?? '')
    .normalize('NFD')
    // Combining marks, plus the modifier letters Strong's uses for the
    // glottals; none of them affect which letter a word belongs under.
    .replace(/[̀-ͯʰ-˿‐-‧]/g, '')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

/**
 * The A–Z bucket an entry belongs in.
 *
 * Prefers the value the build already stored. The fold is kept as a fallback
 * for a database written before `strongs.letter` existed, and because the
 * tests exercise it directly.
 */
export function letterFor(entry: StrongsBrowseEntry): string {
  if (entry.letter) return entry.letter;
  const folded = foldTransliteration(entry.transliteration);
  const first = folded.charAt(0);
  return first >= 'a' && first <= 'z' ? first.toUpperCase() : '#';
}

export type LexiconRow =
  | { kind: 'lexLetter'; id: string; letter: string }
  | { kind: 'lexEntry'; id: string; entry: StrongsBrowseEntry };

/**
 * Interleave letter headings into an already-ordered list.
 *
 * A single pass, no sorting. `listStrongsForBrowse` returns rows ordered by the
 * `sort_key` the build computed, so the work here is only inserting a heading
 * whenever the bucket changes. The previous version sorted in JS and folded
 * each transliteration on every comparison — about 200,000 NFD normalisations
 * — which is what stalled the Words screen on open.
 *
 * Returns the rows plus the index of each heading, which is what the A–Z rail
 * needs to jump: it only ever scrolls to a heading it was told exists.
 */
export function buildLexiconRows(entries: StrongsBrowseEntry[]): {
  rows: LexiconRow[];
  letterIndex: Map<string, number>;
} {
  const rows: LexiconRow[] = [];
  const letterIndex = new Map<string, number>();
  let current = '';

  for (const entry of entries) {
    const letter = letterFor(entry);
    if (letter !== current) {
      current = letter;
      letterIndex.set(letter, rows.length);
      rows.push({ kind: 'lexLetter', id: `L-${letter}`, letter });
    }
    rows.push({ kind: 'lexEntry', id: entry.number, entry });
  }

  return { rows, letterIndex };
}
