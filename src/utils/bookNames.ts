/** Canonical book metadata + aliases for reference parsing. */

export type BookMeta = {
  id: number;
  name: string;
  abbreviation: string;
  testament: 'OT' | 'NT';
  chapterCount: number;
};

export const BOOKS: BookMeta[] = [
  { id: 1, name: 'Genesis', abbreviation: 'Gen', testament: 'OT', chapterCount: 50 },
  { id: 2, name: 'Exodus', abbreviation: 'Exod', testament: 'OT', chapterCount: 40 },
  { id: 3, name: 'Leviticus', abbreviation: 'Lev', testament: 'OT', chapterCount: 27 },
  { id: 4, name: 'Numbers', abbreviation: 'Num', testament: 'OT', chapterCount: 36 },
  { id: 5, name: 'Deuteronomy', abbreviation: 'Deut', testament: 'OT', chapterCount: 34 },
  { id: 6, name: 'Joshua', abbreviation: 'Josh', testament: 'OT', chapterCount: 24 },
  { id: 7, name: 'Judges', abbreviation: 'Judg', testament: 'OT', chapterCount: 21 },
  { id: 8, name: 'Ruth', abbreviation: 'Ruth', testament: 'OT', chapterCount: 4 },
  { id: 9, name: '1 Samuel', abbreviation: '1Sam', testament: 'OT', chapterCount: 31 },
  { id: 10, name: '2 Samuel', abbreviation: '2Sam', testament: 'OT', chapterCount: 24 },
  { id: 11, name: '1 Kings', abbreviation: '1Kgs', testament: 'OT', chapterCount: 22 },
  { id: 12, name: '2 Kings', abbreviation: '2Kgs', testament: 'OT', chapterCount: 25 },
  { id: 13, name: '1 Chronicles', abbreviation: '1Chr', testament: 'OT', chapterCount: 29 },
  { id: 14, name: '2 Chronicles', abbreviation: '2Chr', testament: 'OT', chapterCount: 36 },
  { id: 15, name: 'Ezra', abbreviation: 'Ezra', testament: 'OT', chapterCount: 10 },
  { id: 16, name: 'Nehemiah', abbreviation: 'Neh', testament: 'OT', chapterCount: 13 },
  { id: 17, name: 'Esther', abbreviation: 'Esth', testament: 'OT', chapterCount: 10 },
  { id: 18, name: 'Job', abbreviation: 'Job', testament: 'OT', chapterCount: 42 },
  { id: 19, name: 'Psalms', abbreviation: 'Ps', testament: 'OT', chapterCount: 150 },
  { id: 20, name: 'Proverbs', abbreviation: 'Prov', testament: 'OT', chapterCount: 31 },
  { id: 21, name: 'Ecclesiastes', abbreviation: 'Eccl', testament: 'OT', chapterCount: 12 },
  { id: 22, name: 'Song of Solomon', abbreviation: 'Song', testament: 'OT', chapterCount: 8 },
  { id: 23, name: 'Isaiah', abbreviation: 'Isa', testament: 'OT', chapterCount: 66 },
  { id: 24, name: 'Jeremiah', abbreviation: 'Jer', testament: 'OT', chapterCount: 52 },
  { id: 25, name: 'Lamentations', abbreviation: 'Lam', testament: 'OT', chapterCount: 5 },
  { id: 26, name: 'Ezekiel', abbreviation: 'Ezek', testament: 'OT', chapterCount: 48 },
  { id: 27, name: 'Daniel', abbreviation: 'Dan', testament: 'OT', chapterCount: 12 },
  { id: 28, name: 'Hosea', abbreviation: 'Hos', testament: 'OT', chapterCount: 14 },
  { id: 29, name: 'Joel', abbreviation: 'Joel', testament: 'OT', chapterCount: 3 },
  { id: 30, name: 'Amos', abbreviation: 'Amos', testament: 'OT', chapterCount: 9 },
  { id: 31, name: 'Obadiah', abbreviation: 'Obad', testament: 'OT', chapterCount: 1 },
  { id: 32, name: 'Jonah', abbreviation: 'Jonah', testament: 'OT', chapterCount: 4 },
  { id: 33, name: 'Micah', abbreviation: 'Mic', testament: 'OT', chapterCount: 7 },
  { id: 34, name: 'Nahum', abbreviation: 'Nah', testament: 'OT', chapterCount: 3 },
  { id: 35, name: 'Habakkuk', abbreviation: 'Hab', testament: 'OT', chapterCount: 3 },
  { id: 36, name: 'Zephaniah', abbreviation: 'Zeph', testament: 'OT', chapterCount: 3 },
  { id: 37, name: 'Haggai', abbreviation: 'Hag', testament: 'OT', chapterCount: 2 },
  { id: 38, name: 'Zechariah', abbreviation: 'Zech', testament: 'OT', chapterCount: 14 },
  { id: 39, name: 'Malachi', abbreviation: 'Mal', testament: 'OT', chapterCount: 4 },
  { id: 40, name: 'Matthew', abbreviation: 'Matt', testament: 'NT', chapterCount: 28 },
  { id: 41, name: 'Mark', abbreviation: 'Mark', testament: 'NT', chapterCount: 16 },
  { id: 42, name: 'Luke', abbreviation: 'Luke', testament: 'NT', chapterCount: 24 },
  { id: 43, name: 'John', abbreviation: 'John', testament: 'NT', chapterCount: 21 },
  { id: 44, name: 'Acts', abbreviation: 'Acts', testament: 'NT', chapterCount: 28 },
  { id: 45, name: 'Romans', abbreviation: 'Rom', testament: 'NT', chapterCount: 16 },
  { id: 46, name: '1 Corinthians', abbreviation: '1Cor', testament: 'NT', chapterCount: 16 },
  { id: 47, name: '2 Corinthians', abbreviation: '2Cor', testament: 'NT', chapterCount: 13 },
  { id: 48, name: 'Galatians', abbreviation: 'Gal', testament: 'NT', chapterCount: 6 },
  { id: 49, name: 'Ephesians', abbreviation: 'Eph', testament: 'NT', chapterCount: 6 },
  { id: 50, name: 'Philippians', abbreviation: 'Phil', testament: 'NT', chapterCount: 4 },
  { id: 51, name: 'Colossians', abbreviation: 'Col', testament: 'NT', chapterCount: 4 },
  { id: 52, name: '1 Thessalonians', abbreviation: '1Thess', testament: 'NT', chapterCount: 5 },
  { id: 53, name: '2 Thessalonians', abbreviation: '2Thess', testament: 'NT', chapterCount: 3 },
  { id: 54, name: '1 Timothy', abbreviation: '1Tim', testament: 'NT', chapterCount: 6 },
  { id: 55, name: '2 Timothy', abbreviation: '2Tim', testament: 'NT', chapterCount: 4 },
  { id: 56, name: 'Titus', abbreviation: 'Titus', testament: 'NT', chapterCount: 3 },
  { id: 57, name: 'Philemon', abbreviation: 'Phlm', testament: 'NT', chapterCount: 1 },
  { id: 58, name: 'Hebrews', abbreviation: 'Heb', testament: 'NT', chapterCount: 13 },
  { id: 59, name: 'James', abbreviation: 'Jas', testament: 'NT', chapterCount: 5 },
  { id: 60, name: '1 Peter', abbreviation: '1Pet', testament: 'NT', chapterCount: 5 },
  { id: 61, name: '2 Peter', abbreviation: '2Pet', testament: 'NT', chapterCount: 3 },
  { id: 62, name: '1 John', abbreviation: '1John', testament: 'NT', chapterCount: 5 },
  { id: 63, name: '2 John', abbreviation: '2John', testament: 'NT', chapterCount: 1 },
  { id: 64, name: '3 John', abbreviation: '3John', testament: 'NT', chapterCount: 1 },
  { id: 65, name: 'Jude', abbreviation: 'Jude', testament: 'NT', chapterCount: 1 },
  { id: 66, name: 'Revelation', abbreviation: 'Rev', testament: 'NT', chapterCount: 22 },
];

const EXTRA_ALIASES: Record<string, number> = {
  gen: 1,
  ge: 1,
  gn: 1,
  ex: 2,
  exo: 2,
  exodus: 2,
  lev: 3,
  lv: 3,
  num: 4,
  nu: 4,
  nm: 4,
  deut: 5,
  dt: 5,
  de: 5,
  josh: 6,
  jos: 6,
  judg: 7,
  jdg: 7,
  ju: 7,
  ruth: 8,
  ru: 8,
  '1sam': 9,
  '1sa': 9,
  'i samuel': 9,
  '1 samuel': 9,
  '2sam': 10,
  '2sa': 10,
  'ii samuel': 10,
  '2 samuel': 10,
  '1kgs': 11,
  '1ki': 11,
  '1 kings': 11,
  'i kings': 11,
  '2kgs': 12,
  '2ki': 12,
  '2 kings': 12,
  'ii kings': 12,
  '1chr': 13,
  '1ch': 13,
  '1 chronicles': 13,
  '2chr': 14,
  '2ch': 14,
  '2 chronicles': 14,
  ezra: 15,
  ezr: 15,
  neh: 16,
  ne: 16,
  esth: 17,
  es: 17,
  est: 17,
  job: 18,
  jb: 18,
  ps: 19,
  psa: 19,
  psalm: 19,
  psalms: 19,
  prov: 20,
  pr: 20,
  pro: 20,
  eccl: 21,
  ecc: 21,
  ec: 21,
  qos: 21,
  song: 22,
  sos: 22,
  'song of songs': 22,
  'song of solomon': 22,
  cant: 22,
  isa: 23,
  is: 23,
  jer: 24,
  je: 24,
  lam: 25,
  la: 25,
  ezek: 26,
  eze: 26,
  ez: 26,
  dan: 27,
  da: 27,
  dn: 27,
  hos: 28,
  ho: 28,
  joel: 29,
  jl: 29,
  amos: 30,
  am: 30,
  obad: 31,
  ob: 31,
  jonah: 32,
  jon: 32,
  mic: 33,
  mi: 33,
  nah: 34,
  na: 34,
  hab: 35,
  hb: 35,
  zeph: 36,
  zep: 36,
  hag: 37,
  hg: 37,
  zech: 38,
  zec: 38,
  mal: 39,
  ml: 39,
  matt: 40,
  mat: 40,
  mt: 40,
  matthew: 40,
  mark: 41,
  mrk: 41,
  mk: 41,
  mr: 41,
  luke: 42,
  luk: 42,
  lk: 42,
  john: 43,
  jhn: 43,
  jn: 43,
  joh: 43,
  jh: 43,
  acts: 44,
  act: 44,
  ac: 44,
  rom: 45,
  ro: 45,
  rm: 45,
  romans: 45,
  '1cor': 46,
  '1co': 46,
  '1 cor': 46,
  '1 corinthians': 46,
  'i corinthians': 46,
  'i cor': 46,
  '2cor': 47,
  '2co': 47,
  '2 cor': 47,
  '2 corinthians': 47,
  'ii corinthians': 47,
  gal: 48,
  ga: 48,
  eph: 49,
  ep: 49,
  phil: 50,
  php: 50,
  col: 51,
  '1thess': 52,
  '1th': 52,
  '1 thessalonians': 52,
  '2thess': 53,
  '2th': 53,
  '2 thessalonians': 53,
  '1tim': 54,
  '1ti': 54,
  '1 timothy': 54,
  '2tim': 55,
  '2ti': 55,
  '2 timothy': 55,
  titus: 56,
  tit: 56,
  phlm: 57,
  phm: 57,
  philemon: 57,
  heb: 58,
  he: 58,
  jas: 59,
  jam: 59,
  james: 59,
  '1pet': 60,
  '1pe': 60,
  '1 peter': 60,
  '2pet': 61,
  '2pe': 61,
  '2 peter': 61,
  '1john': 62,
  '1jn': 62,
  '1jh': 62,
  '1 john': 62,
  '1 jn': 62,
  '2john': 63,
  '2jn': 63,
  '2jh': 63,
  '2 john': 63,
  '3john': 64,
  '3jn': 64,
  '3jh': 64,
  '3 john': 64,
  jude: 65,
  jud: 65,
  rev: 66,
  re: 66,
  revelation: 66,
  apocalypse: 66,
};

const lookup = new Map<string, number>();

function normalizeKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

for (const book of BOOKS) {
  lookup.set(normalizeKey(book.name), book.id);
  lookup.set(normalizeKey(book.abbreviation), book.id);
}
for (const [alias, id] of Object.entries(EXTRA_ALIASES)) {
  lookup.set(normalizeKey(alias), id);
}

export function getBookById(id: number): BookMeta | undefined {
  return BOOKS.find((b) => b.id === id);
}

export function resolveBookId(name: string): number | null {
  const key = normalizeKey(name);
  const exact = lookup.get(key);
  if (exact) return exact;

  // Prefix match for rushed typing ("genesi", "corinth", "revel").
  if (key.length < 2) return null;
  const hits = new Set<number>();
  const keyCv = stripVowels(key);
  for (const [alias, id] of lookup) {
    if (alias.startsWith(key) || key.startsWith(alias)) hits.add(id);
    // Consonant skeleton on short aliases: "jh" → jhn / john, not jonah.
    const aliasCv = stripVowels(alias);
    if (
      keyCv.length >= 2 &&
      aliasCv.startsWith(keyCv) &&
      (keyCv.length >= 3 || alias.replace(/\s/g, '').length <= 4)
    ) {
      hits.add(id);
    }
  }
  if (hits.size === 1) return [...hits][0];

  // Ambiguous John-family shorthand ("jh", "jo") → Gospel of John for full refs.
  if (hits.has(43) && ![...hits].some((id) => id !== 43 && id < 40) && !/^[123]/.test(key)) {
    const onlyJohnish = [...hits].every((id) => id === 43 || id === 62 || id === 63 || id === 64);
    if (onlyJohnish) return 43;
  }

  // Prefer the shortest alias that shares a long common prefix (typo-tolerant-ish).
  let best: { id: number; score: number } | null = null;
  for (const [alias, id] of lookup) {
    if (alias.length < 3 || key.length < 3) continue;
    const score = sharedPrefixLength(alias, key);
    if (score < 3) continue;
    if (!best || score > best.score) best = { id, score };
  }
  return best?.id ?? null;
}

function stripVowels(s: string): string {
  return s.replace(/[aeiou]/g, '');
}

function sharedPrefixLength(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let i = 0;
  while (i < n && a[i] === b[i]) i++;
  return i;
}

/**
 * Fuzzy book picker for search — returns every book that matches a short
 * prefix / abbreviation / consonant skeleton ("jh" → John, 1–3 John).
 */
export function suggestBooks(query: string, limit = 12): BookMeta[] {
  const key = normalizeKey(query).replace(/\.+$/, '');
  if (key.length < 1) return [];

  const keyCv = stripVowels(key);
  const scored = new Map<number, number>();

  const bump = (id: number, score: number) => {
    scored.set(id, Math.max(scored.get(id) ?? 0, score));
  };

  for (const [alias, id] of lookup) {
    if (alias === key) bump(id, 100);
    else if (alias.startsWith(key)) bump(id, 90 - Math.min(20, alias.length - key.length));
    else if (key.length >= 2 && keyCv.length >= 2) {
      const aliasCv = stripVowels(alias);
      // Short consonant skeletons ("jh") only against short aliases (jhn/john),
      // so "jonah" does not crowd out the Johns.
      if (
        aliasCv.startsWith(keyCv) &&
        (keyCv.length >= 3 || alias.replace(/\s/g, '').length <= 4)
      ) {
        bump(id, 75);
      }
    }
  }

  // "john" should also surface 1/2/3 John even when typed without a number.
  for (const book of BOOKS) {
    const base = normalizeKey(book.name).replace(/^[123]\s+/, '');
    if (key.length >= 2 && (base.startsWith(key) || stripVowels(base).startsWith(keyCv))) {
      bump(book.id, book.name.startsWith('1') || book.name.startsWith('2') || book.name.startsWith('3') ? 70 : 85);
    }
  }

  return [...scored.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, limit)
    .map(([id]) => getBookById(id)!)
    .filter(Boolean);
}

export function formatReference(
  bookId: number,
  chapter: number,
  verseStart: number,
  verseEnd?: number | null
): string {
  const book = getBookById(bookId);
  const name = book?.name ?? `Book ${bookId}`;
  if (verseEnd && verseEnd !== verseStart) {
    return `${name} ${chapter}:${verseStart}-${verseEnd}`;
  }
  return `${name} ${chapter}:${verseStart}`;
}
