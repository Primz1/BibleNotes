import { create } from 'zustand';

import { getBookById } from '@/src/utils/bookNames';

type BibleState = {
  translation: string;
  bookId: number;
  chapter: number;
  setTranslation: (t: string) => void;
  setPassage: (bookId: number, chapter: number) => void;
  nextChapter: () => void;
  prevChapter: () => void;
};

export const useBibleStore = create<BibleState>((set, get) => ({
  translation: 'WEB',
  bookId: 43,
  chapter: 3,

  setTranslation: (translation) => set({ translation }),

  setPassage: (bookId, chapter) => set({ bookId, chapter }),

  nextChapter: () => {
    const { bookId, chapter } = get();
    const book = getBookById(bookId);
    if (!book) return;
    if (chapter < book.chapterCount) {
      set({ chapter: chapter + 1 });
      return;
    }
    if (bookId < 66) {
      set({ bookId: bookId + 1, chapter: 1 });
    }
  },

  prevChapter: () => {
    const { bookId, chapter } = get();
    if (chapter > 1) {
      set({ chapter: chapter - 1 });
      return;
    }
    if (bookId > 1) {
      const prev = getBookById(bookId - 1);
      if (prev) set({ bookId: prev.id, chapter: prev.chapterCount });
    }
  },
}));
