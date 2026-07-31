import * as SQLite from 'expo-sqlite';

let bibleDb: SQLite.SQLiteDatabase | null = null;
let resolveReady: ((db: SQLite.SQLiteDatabase) => void) | null = null;
const readyPromise = new Promise<SQLite.SQLiteDatabase>((resolve) => {
  resolveReady = resolve;
});

/** Called once from the SQLiteProvider bridge after bible.db is opened from assets. */
export function setBibleDb(db: SQLite.SQLiteDatabase) {
  bibleDb = db;
  resolveReady?.(db);
  resolveReady = null;
}

export async function getBibleDb(): Promise<SQLite.SQLiteDatabase> {
  if (bibleDb) return bibleDb;
  return readyPromise;
}

export function getBibleDbSync(): SQLite.SQLiteDatabase | null {
  return bibleDb;
}
