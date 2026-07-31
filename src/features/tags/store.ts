import { create } from 'zustand';

import { getAppDb } from '@/src/database';
import * as tagsDb from '@/src/database/app/tags';
import type { TagWithCount } from '@/src/database/app/tags';

type TagsState = {
  tags: TagWithCount[];
  loadTags: () => Promise<void>;
};

export const useTagsStore = create<TagsState>((set) => ({
  tags: [],
  loadTags: async () => {
    const db = await getAppDb();
    const tags = await tagsDb.listTags(db);
    set({ tags });
  },
}));
