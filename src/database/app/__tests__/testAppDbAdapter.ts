import type Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';

/**
 * A better-sqlite3-backed stand-in for expo-sqlite's SQLiteDatabase, used to
 * test migrateAppDb's real transaction semantics. Mirrors
 * src/database/bible/__tests__/testDbAdapter.ts's approach (a devDependency
 * already used by the build scripts, wrapped in the minimal async surface
 * app code calls), but adds withTransactionAsync/withExclusiveTransactionAsync
 * via real BEGIN/COMMIT/ROLLBACK so migration atomicity is tested against
 * actual SQLite transaction behavior, not a mock.
 *
 * Single-connection, so withExclusiveTransactionAsync here doesn't open a
 * second connection like the real expo-sqlite implementation does — but
 * every migration step is written to operate only on the `txn` it's handed,
 * never nesting its own BEGIN, so this is sufficient to prove atomicity.
 */
export function createTestAppDb(): SQLiteDatabase {
  const BetterSqlite3 = require('better-sqlite3') as typeof Database;
  const raw = new BetterSqlite3(':memory:');
  raw.pragma('foreign_keys = ON');

  const adapter: Record<string, unknown> = {
    async execAsync(sql: string): Promise<void> {
      raw.exec(sql);
    },
    async runAsync(sql: string, params: unknown[] = []) {
      const info = raw.prepare(sql).run(...(params as never[]));
      return { changes: info.changes, lastInsertRowId: Number(info.lastInsertRowid) };
    },
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as never[])) as T[];
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return (raw.prepare(sql).get(...(params as never[])) as T | undefined) ?? null;
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    async withExclusiveTransactionAsync(
      task: (txn: SQLiteDatabase) => Promise<void>
    ): Promise<void> {
      raw.exec('BEGIN');
      try {
        await task(adapter as unknown as SQLiteDatabase);
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  };

  return adapter as unknown as SQLiteDatabase;
}

export function hasBetterSqlite3(): boolean {
  try {
    require('better-sqlite3');
    return true;
  } catch {
    return false;
  }
}
