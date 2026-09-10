/**
 * Capitalisation for user-facing labels.
 *
 * Nave's topic names ship in caps ("FEAR", "ABSTINENCE, TOTAL") because that
 * is how the 1897 index prints them. Anything the user types, and any English
 * gloss pulled from a lexicon row, arrives in whatever case it happened to be
 * stored in — and a list mixing "FAITH" with "sit" reads like a bug.
 *
 * Deliberately limited to English display text. Greek and Hebrew lemmas
 * (ἀγάπη, אָהַב) and their transliterations are lowercase *correctly*; forcing
 * a capital onto them would misspell the word.
 */

/** First letter up, rest untouched — safe for a sentence or a gloss. */
export function capitalizeFirst(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;
  return trimmed[0].toLocaleUpperCase() + trimmed.slice(1);
}

/** Words that stay lowercase inside a title, unless they lead it. */
const MINOR_WORDS = new Set([
  'a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'from', 'in', 'of',
  'on', 'or', 'the', 'to', 'with',
]);

/**
 * Title-case a name the user typed: "fear of the lord" → "Fear of the Lord".
 *
 * An all-caps input is left alone, so pasting a Nave's name ("GRACE OF GOD")
 * doesn't get quietly rewritten into something that no longer matches the
 * index it came from.
 */
export function titleCaseName(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  if (!trimmed) return trimmed;
  if (trimmed === trimmed.toLocaleUpperCase() && /[A-Z]/.test(trimmed)) return trimmed;

  return trimmed
    .split(' ')
    .map((word, i) => {
      const lower = word.toLocaleLowerCase();
      if (i > 0 && MINOR_WORDS.has(lower)) return lower;
      // Keep interior capitals a user typed on purpose (e.g. "McCheyne").
      return word[0].toLocaleUpperCase() + word.slice(1);
    })
    .join(' ');
}
