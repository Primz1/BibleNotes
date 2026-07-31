/** Build forgiving FTS5 queries for rushed typing. */

export function normalizeSearchText(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[“”"']/g, ' ')
    .replace(/[^\p{L}\p{N}\s#:-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenizeSearch(input: string): string[] {
  return normalizeSearchText(input)
    .split(/\s+/)
    .map((t) => t.replace(/^#+/, ''))
    .filter((t) => t.length >= 1);
}

/**
 * Prefer prefix-AND for precision; callers can fall back to OR / LIKE.
 * Tokens shorter than 2 chars are still included as exact prefixes.
 */
export function buildFtsAndQuery(input: string): string | null {
  const tokens = tokenizeSearch(input);
  if (!tokens.length) return null;
  return tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' ');
}

export function buildFtsOrQuery(input: string): string | null {
  const tokens = tokenizeSearch(input);
  if (!tokens.length) return null;
  return tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' OR ');
}
