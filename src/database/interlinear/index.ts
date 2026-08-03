import * as SQLite from 'expo-sqlite';

import { isInterlinearDbDownloaded, openInterlinearDbFile } from './download';

let interlinearDb: SQLite.SQLiteDatabase | null = null;
let openPromise: Promise<SQLite.SQLiteDatabase> | null = null;

/** Called once the downloaded interlinear.db has been opened. */
export function setInterlinearDb(db: SQLite.SQLiteDatabase) {
  interlinearDb = db;
  openPromise = null;
}

/**
 * Resolves once interlinear.db is open. Throws immediately (does not hang)
 * when the optional download hasn't happened yet — callers fall back to
 * bible.db's bundled Strong's data instead.
 */
export async function getInterlinearDb(): Promise<SQLite.SQLiteDatabase> {
  if (interlinearDb) return interlinearDb;
  if (!isInterlinearDbDownloaded()) {
    throw new Error('Interlinear data has not been downloaded yet.');
  }
  if (!openPromise) {
    openPromise = openInterlinearDbFile().then((db) => {
      interlinearDb = db;
      return db;
    });
  }
  return openPromise;
}

export function getInterlinearDbSync(): SQLite.SQLiteDatabase | null {
  return interlinearDb;
}

/** Called after the downloaded file is deleted so the next access re-opens it. */
export function clearInterlinearDb() {
  interlinearDb = null;
  openPromise = null;
}
