import { create } from 'zustand';

/**
 * Cross-tab handoff for “Open in reader” from Study / Search.
 * Survives the navigate to the Bible tab before BibleReader applies the jump.
 */
export type ReaderJump = {
  bookId: number;
  chapter: number;
  verse: number;
  /** Select the verse so the underline + VerseSelectionBar actions appear. */
  select: boolean;
};

type ReaderJumpState = {
  pending: ReaderJump | null;
  requestJump: (jump: ReaderJump) => void;
  consumeJump: () => ReaderJump | null;
};

export const useReaderJumpStore = create<ReaderJumpState>((set, get) => ({
  pending: null,
  requestJump: (jump) => set({ pending: jump }),
  consumeJump: () => {
    const value = get().pending;
    if (value) set({ pending: null });
    return value;
  },
}));
