import { create } from 'zustand';

/**
 * The verse a tap asked to see.
 *
 * Deliberately tiny and separate from `useBibleStore`: opening a reference used
 * to mean mounting the whole chapter reader — FlashList, scrubber, pickers,
 * interlinear checks, chapter-wide word maps — to show one verse, and it also
 * resized the split pane, forcing a re-layout of the entire un-virtualised note.
 * The data was never the cost (a single-verse read is ~2ms); the viewer was.
 */
export type VerseTarget = {
  label: string;
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd: number | null;
};

type VersePreviewState = {
  target: VerseTarget | null;
  open: (target: VerseTarget) => void;
  close: () => void;
};

export const useVersePreviewStore = create<VersePreviewState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}));
