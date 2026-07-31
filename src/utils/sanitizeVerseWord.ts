/**
 * USFX/BSB tagging sometimes left style attributes and tag crumbs in verse_words
 * (e.g. style="b", style="q2">Selah, /p>, sfm="m"). Strip those so lexicon UI
 * only shows human-facing words.
 */

const ATTR_PREFIX = /^(?:style|sfm|level|class|id)\s*=/i;
/** Bare USFM/USFX marker names that leak when tags are mis-tokenized. */
const MARKER_CRUMB =
  /^(?:b|p|q|m|d|li|li1|li2|qr|pc|pmo|nb|cls|bili|ms|mr|r|sp)$/i;

export function sanitizeVerseWordToken(raw: string): string | null {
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

/** Returns a copy with cleaned `word`, or null if the token should be dropped. */
export function sanitizeVerseWord<T extends { word: string; strongs_number?: string | null }>(
  row: T
): T | null {
  const cleaned = sanitizeVerseWordToken(row.word);
  if (cleaned == null) return null;
  if (cleaned === row.word) return row;
  return { ...row, word: cleaned };
}
