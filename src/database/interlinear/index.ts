import * as SQLite from 'expo-sqlite';

let interlinearDb: SQLite.SQLiteDatabase | null = null;
let resolveReady: ((db: SQLite.SQLiteDatabase) => void) | null = null;
const readyPromise = new Promise<SQLite.SQLiteDatabase>((resolve) => {
  resolveReady = resolve;
});

/** Called once from the nested SQLiteProvider bridge. */
export function setInterlinearDb(db: SQLite.SQLiteDatabase) {
  interlinearDb = db;
  resolveReady?.(db);
  resolveReady = null;
}

export async function getInterlinearDb(): Promise<SQLite.SQLiteDatabase> {
  if (interlinearDb) return interlinearDb;
  return readyPromise;
}

export function getInterlinearDbSync(): SQLite.SQLiteDatabase | null {
  return interlinearDb;
}
