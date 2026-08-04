import { create } from 'zustand';
import * as Sentry from '@sentry/react-native';

import { getAppDb } from '@/src/database';
import * as foldersDb from '@/src/database/app/folders';
import type { Folder } from '@/src/types/models';

type FoldersState = {
  folders: Folder[];
  loadFolders: () => Promise<void>;
  createFolder: (name: string, parentId?: string | null) => Promise<Folder>;
};

export const useFoldersStore = create<FoldersState>((set, get) => ({
  folders: [],

  loadFolders: async () => {
    try {
      const db = await getAppDb();
      const folders = await foldersDb.ensureDefaultFolders(db);
      set({ folders });
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      // Keep whatever folders were last loaded rather than clearing the pills;
      // the Notes screen still shows its own error state from loadNotes.
    }
  },

  createFolder: async (name, parentId = null) => {
    const db = await getAppDb();
    const folder = await foldersDb.createFolder(db, name, parentId);
    await get().loadFolders();
    return folder;
  },
}));
