import path from 'node:path';
import type Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * Opens the real generated bible.db (built by `npm run build:bible`) through
 * better-sqlite3 — already a devDependency used by the build scripts — and
 * wraps it in the minimal async surface our queries in
 * src/database/bible/queries.ts actually call (getAllAsync / getFirstAsync).
 * Lets integration tests validate scripture-engine bounds and FTS behavior
 * against real data instead of a hand-rolled fixture.
 */
export function bibleDbPath(): string {
  return path.join(__dirname, '..', '..', '..', '..', 'assets', 'bible', 'bible.db');
}

export function openTestBibleDb(): SQLiteDatabase {
  // Lazy require: better-sqlite3 is a native module and the test suite must
  // still skip cleanly (see hasBibleDb()) when it or the .db file is absent.
  const BetterSqlite3 = require('better-sqlite3') as typeof Database;
  const raw = new BetterSqlite3(bibleDbPath(), { readonly: true, fileMustExist: true });

  return {
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as never[])) as T[];
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return (raw.prepare(sql).get(...(params as never[])) as T | undefined) ?? null;
    },
  } as unknown as SQLiteDatabase;
}

export function hasBibleDb(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    require('better-sqlite3');
    return require('node:fs').existsSync(bibleDbPath());
  } catch {
    return false;
  }
}
