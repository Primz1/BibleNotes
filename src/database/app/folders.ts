import type { SQLiteDatabase } from 'expo-sqlite';

import type { Folder } from '@/src/types/models';
import { createId, now } from '@/src/utils/id';

type FolderRow = {
  id: string;
  name: string;
  parent_id: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

function mapFolder(row: FolderRow): Folder {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listFolders(db: SQLiteDatabase): Promise<Folder[]> {
  const rows = await db.getAllAsync<FolderRow>(
    `SELECT * FROM folders ORDER BY sort_order ASC, name COLLATE NOCASE ASC`
  );
  return rows.map(mapFolder);
}

export async function createFolder(
  db: SQLiteDatabase,
  name: string,
  parentId: string | null = null
): Promise<Folder> {
  const id = createId();
  const timestamp = now();
  const max = await db.getFirstAsync<{ m: number | null }>(
    `SELECT MAX(sort_order) AS m FROM folders WHERE parent_id IS ?`,
    [parentId]
  );
  const sortOrder = (max?.m ?? -1) + 1;

  await db.runAsync(
    `INSERT INTO folders (id, name, parent_id, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [id, name.trim(), parentId, sortOrder, timestamp, timestamp]
  );

  return {
    id,
    name: name.trim(),
    parentId,
    sortOrder,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function renameFolder(
  db: SQLiteDatabase,
  id: string,
  name: string
): Promise<void> {
  await db.runAsync(`UPDATE folders SET name = ?, updated_at = ? WHERE id = ?`, [
    name.trim(),
    now(),
    id,
  ]);
}

export async function deleteFolder(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`DELETE FROM folders WHERE id = ?`, [id]);
}

export async function ensureDefaultFolders(db: SQLiteDatabase): Promise<Folder[]> {
  const existing = await listFolders(db);
  if (existing.length > 0) return existing;

  const defaults = ['Sermons', 'Study', 'Prayer'];
  const created: Folder[] = [];
  for (const name of defaults) {
    created.push(await createFolder(db, name));
  }
  return created;
}
