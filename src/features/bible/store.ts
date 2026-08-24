import { create } from 'zustand';

import { getBookById } from '@/src/utils/bookNames';

type BibleState = {
  translation: string;
  bookId: number;
  chapter: number;
  /**
   * Verse to land on, part of the address rather than reader-internal state.
   *
   * Without this the only thing anyone could ask for was a chapter, so opening
   * "1 Samuel 30:8" put you at 1 Samuel 30 verse 1 — which reads as "my verse
   * didn't resolve" for every reference that isn't verse 1. The reader clears
   * it once it has scrolled there.
   */
  verse: number | null;
  setTranslation: (t: string) => void;
  setPassage: (bookId: number, chapter: number, verse?: number | null) => void;
  clearVerseTarget: () => void;
  nextChapter: () => void;
  prevChapter: () => void;
};

export const useBibleStore = create<BibleState>((set, get) => ({
  translation: 'WEB',
  bookId: 43,
  chapter: 3,
  verse: null,

  setTranslation: (translation) => set({ translation }),

  setPassage: (bookId, chapter, verse = null) => set({ bookId, chapter, verse }),

  clearVerseTarget: () => set({ verse: null }),

  nextChapter: () => {
    const { bookId, chapter } = get();
    const book = getBookById(bookId);
    if (!book) return;
    if (chapter < book.chapterCount) {
      set({ chapter: chapter + 1, verse: null });
      return;
    }
    if (bookId < 66) {
      set({ bookId: bookId + 1, chapter: 1, verse: null });
    }
  },

  prevChapter: () => {
    const { bookId, chapter } = get();
    if (chapter > 1) {
      set({ chapter: chapter - 1, verse: null });
      return;
    }
    if (bookId > 1) {
      const prev = getBookById(bookId - 1);
      if (prev) set({ bookId: prev.id, chapter: prev.chapterCount, verse: null });
    }
  },
}));
