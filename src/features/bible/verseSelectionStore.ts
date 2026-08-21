import { create } from 'zustand';

/**
 * Which verses are tapped in the chapter currently on screen.
 *
 * Scoped to one chapter on purpose. Selecting across chapters would make the
 * action bar's meaning ambiguous ("add 40 verses from six books?") and force
 * every action to carry its own book/chapter context. Moving to another
 * chapter clears the selection — the documented choice for the spec's open
 * question.
 *
 * Rows subscribe with `useVerseSelectionStore((s) => s.verses.has(n))`. Every
 * row re-runs that O(1) selector on a toggle, but zustand compares the boolean
 * result, so only the row whose state actually flipped re-renders.
 */

type VerseSelectionState = {
  /** Chapter the selection belongs to; null when nothing is selected. */
  bookId: number | null;
  chapter: number | null;
  verses: Set<number>;

  toggle: (bookId: number, chapter: number, verse: number) => void;
  /** Replace the selection with exactly one verse (used by Open-in-reader jumps). */
  selectOnly: (bookId: number, chapter: number, verse: number) => void;
  /** Drop the selection if the reader has moved to a different chapter. */
  syncChapter: (bookId: number, chapter: number) => void;
  clear: () => void;
};

const EMPTY: Set<number> = new Set();

export const useVerseSelectionStore = create<VerseSelectionState>((set, get) => ({
  bookId: null,
  chapter: null,
  verses: EMPTY,

  toggle: (bookId, chapter, verse) => {
    const s = get();
    // A tap in a different chapter starts a fresh selection rather than
    // silently joining one the user can no longer see.
    const sameChapter = s.bookId === bookId && s.chapter === chapter;
    const next = new Set(sameChapter ? s.verses : []);
    if (next.has(verse)) next.delete(verse);
    else next.add(verse);
    set({
      bookId: next.size ? bookId : null,
      chapter: next.size ? chapter : null,
      verses: next,
    });
  },

  selectOnly: (bookId, chapter, verse) => {
    set({ bookId, chapter, verses: new Set([verse]) });
  },

  syncChapter: (bookId, chapter) => {
    const s = get();
    if (s.verses.size === 0) return;
    if (s.bookId === bookId && s.chapter === chapter) return;
    set({ bookId: null, chapter: null, verses: EMPTY });
  },

  clear: () => {
    if (get().verses.size === 0) return;
    set({ bookId: null, chapter: null, verses: EMPTY });
  },
}));

/** Selected verse numbers in reading order. */
export function selectedVersesInOrder(verses: Set<number>): number[] {
  return [...verses].sort((a, b) => a - b);
}

/**
 * Collapse selected verse numbers into a readable range list: [1,2,3,7] → "1-3, 7".
 * Used for labels and copied text, so a 12-verse selection doesn't print
 * twelve numbers.
 */
export function formatVerseRanges(verses: number[]): string {
  if (verses.length === 0) return '';
  const parts: string[] = [];
  let start = verses[0];
  let prev = verses[0];

  for (let i = 1; i <= verses.length; i++) {
    const n = verses[i];
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    parts.push(start === prev ? `${start}` : `${start}-${prev}`);
    if (n === undefined) break;
    start = n;
    prev = n;
  }
  return parts.join(', ');
}
