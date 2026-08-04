import { create } from 'zustand';

/**
 * Cross-screen handoff for “Study this word” — survives Lexicon close before
 * StudyPanel mounts on Search or the note split pane.
 */
type StudyLaunchState = {
  pendingStrongs: string | null;
  /** When set, Search screen switches to the Study segment. */
  openSearchStudy: boolean;
  consumePendingStrongs: () => string | null;
  consumeOpenSearchStudy: () => boolean;
  requestStudy: (strongsNumber: string, opts?: { openSearch?: boolean }) => void;
};

export const useStudyLaunchStore = create<StudyLaunchState>((set, get) => ({
  pendingStrongs: null,
  openSearchStudy: false,
  requestStudy: (strongsNumber, opts) => {
    set((state) => ({
      pendingStrongs: strongsNumber.trim().toUpperCase(),
      openSearchStudy:
        opts?.openSearch === true ? true : opts?.openSearch === false ? false : state.openSearchStudy,
    }));
  },
  consumePendingStrongs: () => {
    const value = get().pendingStrongs;
    if (value) set({ pendingStrongs: null });
    return value;
  },
  consumeOpenSearchStudy: () => {
    const value = get().openSearchStudy;
    if (value) set({ openSearchStudy: false });
    return value;
  },
}));
