import type { SQLiteDatabase } from 'expo-sqlite';

import type { Tag } from '@/src/types/models';

export type TagWithCount = Tag & { count: number };

export async function listTags(db: SQLiteDatabase): Promise<TagWithCount[]> {
  return db.getAllAsync<TagWithCount>(
    `SELECT t.id, t.name, COUNT(nt.note_id) AS count
     FROM tags t
     LEFT JOIN note_tags nt ON nt.tag_id = t.id
     LEFT JOIN notes n ON n.id = nt.note_id AND n.deleted_at IS NULL
     GROUP BY t.id
     HAVING count > 0
     ORDER BY t.name COLLATE NOCASE`
  );
}
