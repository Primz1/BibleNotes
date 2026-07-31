import { create } from 'zustand';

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
    const db = await getAppDb();
    const folders = await foldersDb.ensureDefaultFolders(db);
    set({ folders });
  },

  createFolder: async (name, parentId = null) => {
    const db = await getAppDb();
    const folder = await foldersDb.createFolder(db, name, parentId);
    await get().loadFolders();
    return folder;
  },
}));
