import { create } from 'zustand';

import type { StrongsEntry } from '@/src/database/bible/queries';

type LexiconState = {
  visible: boolean;
  entry: StrongsEntry | null;
  word: string | null;
  open: (payload: { word: string; entry: StrongsEntry | null }) => void;
  close: () => void;
};

export const useLexiconStore = create<LexiconState>((set) => ({
  visible: false,
  entry: null,
  word: null,
  open: ({ word, entry }) => set({ visible: true, word, entry }),
  close: () => set({ visible: false }),
}));
