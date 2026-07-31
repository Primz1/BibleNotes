import * as SQLite from 'expo-sqlite';

import { migrateAppDb } from './app/schema';

let appDb: SQLite.SQLiteDatabase | null = null;
let initPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getAppDb(): Promise<SQLite.SQLiteDatabase> {
  if (appDb) return appDb;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const db = await SQLite.openDatabaseAsync('app.db');
    await migrateAppDb(db);
    appDb = db;
    return db;
  })();

  try {
    return await initPromise;
  } catch (error) {
    initPromise = null;
    throw error;
  }
}

export async function initDatabase(): Promise<void> {
  await getAppDb();
}
