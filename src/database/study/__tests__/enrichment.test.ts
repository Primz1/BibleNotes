import { execFileSync } from 'node:child_process';
import path from 'node:path';
import type Database from 'better-sqlite3';
import type { SQLiteDatabase } from 'expo-sqlite';

import { getPassageWindow, passageWindowBounds } from '../queries';
import { bibleDbPath, hasBibleDb } from '@/src/database/bible/__tests__/testDbAdapter';

function wrap(raw: Database.Database): SQLiteDatabase {
  return {
    async getAllAsync<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      return raw.prepare(sql).all(...(params as never[])) as T[];
    },
    async getFirstAsync<T>(sql: string, params: unknown[] = []): Promise<T | null> {
      return (raw.prepare(sql).get(...(params as never[])) as T | undefined) ?? null;
    },
  } as unknown as SQLiteDatabase;
}

describe('passageWindowBounds', () => {
  it('clamps to the start of the chapter', () => {
    expect(passageWindowBounds(1, 16, 2)).toEqual({ start: 1, end: 3 });
  });

  it('clamps to the end of the chapter', () => {
    expect(passageWindowBounds(16, 16, 2)).toEqual({ start: 14, end: 16 });
  });

  it('keeps a mid-chapter verse with both neighbors', () => {
    expect(passageWindowBounds(16, 36, 2)).toEqual({ start: 14, end: 18 });
  });
});

const maybeDescribe = hasBibleDb() ? describe : describe.skip;

maybeDescribe('getPassageWindow against real bible.db', () => {
  const BetterSqlite3 = require('better-sqlite3') as typeof Database;
  const raw = new BetterSqlite3(':memory:');
  raw.exec(`ATTACH DATABASE '${bibleDbPath().replace(/\\/g, '/')}' AS bible`);
  const db = wrap(raw);

  it('returns John 3:14–18 for John 3:16 with no network', async () => {
    const window = await getPassageWindow(db, 43, 3, 16, 2);
    expect(window).not.toBeNull();
    expect(window?.focusVerse).toBe(16);
    expect(window?.verses.map((v) => v.verse)).toEqual([14, 15, 16, 17, 18]);
    expect(window?.verses.find((v) => v.verse === 16)?.text.toLowerCase()).toContain('loved');
  });

  it('clamps Psalm 1:1 so it does not invent verse 0 or a second chapter', async () => {
    const window = await getPassageWindow(db, 19, 1, 1, 2);
    expect(window?.verses[0]?.verse).toBe(1);
    expect(window?.verses.every((v) => v.chapter === 1)).toBe(true);
  });
});

maybeDescribe('compileEnrichment ships only reviewed summaries', () => {
  it('drops pending and rejected rows', () => {
    execFileSync(process.execPath, [path.join(__dirname, '../../../../scripts/study/run-compile-fixture.mjs')], {
      stdio: 'inherit',
    });
  });
});
