/**
 * Whisper mis-transcriptions of book names, and books whose names are also
 * ordinary English words.
 *
 * A static lookup on purpose — the failure modes here are a known, finite set
 * that a model would only make less predictable.
 */

/**
 * Things speech recognition actually produces, mapped to the book meant.
 *
 * Keys are lowercase and matched on whole-word boundaries. Values must be
 * names `resolveBookId` already understands.
 */
export const ASR_BOOK_HOMOPHONES: Record<string, string> = {
  // Philippians is the single most-mangled book name in sermon audio.
  filipinos: 'philippians',
  filipians: 'philippians',
  phillipians: 'philippians',
  philipians: 'philippians',
  'philippi ans': 'philippians',
  // Plural slips
  revelations: 'revelation',
  proverb: 'proverbs',
  psalm: 'psalms',
  ecclesiasties: 'ecclesiastes',
  ecclesiastics: 'ecclesiastes',
  // Truncations
  colossions: 'colossians',
  collosians: 'colossians',
  thessalonions: 'thessalonians',
  thesalonians: 'thessalonians',
  corinthans: 'corinthians',
  corinthiams: 'corinthians',
  galations: 'galatians',
  ephesains: 'ephesians',
  hebrewes: 'hebrews',
  // Prophets
  isiah: 'isaiah',
  isaish: 'isaiah',
  jeremaiah: 'jeremiah',
  ezekial: 'ezekiel',
  zecharia: 'zechariah',
  zephania: 'zephaniah',
  habbakuk: 'habakkuk',
  malichi: 'malachi',
  nehemia: 'nehemiah',
  // Gospels and history
  mathew: 'matthew',
  matthews: 'matthew',
  lukes: 'luke',
  deuteronmy: 'deuteronomy',
  dueteronomy: 'deuteronomy',
  levitcus: 'leviticus',
  numburs: 'numbers',
};

/**
 * Books whose names collide with ordinary speech.
 *
 * "I have a job", "make your mark", "acts of kindness", "the numbers don't
 * lie" — all of these would otherwise become Scripture. These books still
 * resolve normally when a chapter/verse follows or a "book of" cue precedes,
 * but they may never be inferred from the bare word: they cannot establish
 * carry-over context, and they are never reachable by fuzzy matching.
 */
export const COMMON_WORD_BOOKS: ReadonlySet<string> = new Set([
  'job',
  'mark',
  'acts',
  'numbers',
  'judges',
  'kings',
  'genesis',
  'james',
  'ruth',
  'esther',
  'daniel',
  'jude',
  'hosea',
  'joel',
  'amos',
  'jonah',
  'philemon',
  'titus',
]);

/** True when this book name needs corroboration before it counts as a reference. */
export function isCommonWordBook(name: string): boolean {
  return COMMON_WORD_BOOKS.has(name.trim().toLowerCase());
}

/** Rewrite known ASR slips in place, preserving everything else. */
export function applyHomophones(text: string): string {
  let out = text;
  for (const [wrong, right] of Object.entries(ASR_BOOK_HOMOPHONES)) {
    out = out.replace(new RegExp(`\\b${wrong}\\b`, 'gi'), right);
  }
  return out;
}
