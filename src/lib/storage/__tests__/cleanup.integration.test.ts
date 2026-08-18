/**
 * Safety-critical integration test for the sweep engine, run against a REAL temp
 * filesystem (real byte sizes + mtimes) and a REAL SQLite attachments table
 * (better-sqlite3). Proves, with numbers: cache shrinks, only cache categories
 * change, the denylist holds, and no live/referenced data is ever deleted.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { audioKeys, type CacheCategory } from '../cacheManifest';
import { sweep, type AudioGuard } from '../cleanup';
import {
  activeRecordingKeys,
  registerActiveRecording,
  unregisterActiveRecording,
} from '../recordingRegistry';
import { nodeCacheFs } from './testCacheFsAdapter';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const BetterSqlite3 = require('better-sqlite3') as typeof import('better-sqlite3');

type BuiltTree = {
  root: string;
  recordingsDir: string;
  printDir: string;
  modelsDir: string;
  files: Record<string, { uri: string; size: number }>;
  db: import('better-sqlite3').Database;
  referencedUri: string;
  inProgressUri: string;
  now: number;
};

function writeFile(dir: string, name: string, size: number, ageMs: number, now: number): { uri: string; size: number } {
  const uri = path.join(dir, name);
  fs.writeFileSync(uri, Buffer.alloc(size, 1));
  const when = new Date(now - ageMs);
  fs.utimesSync(uri, when, when);
  return { uri, size };
}

function build(): BuiltTree {
  const now = Date.now();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-cache-'));
  const recordingsDir = path.join(root, 'cache', 'recordings');
  const printDir = path.join(root, 'cache', 'Print');
  const modelsDir = path.join(root, 'document', 'whisper-models');
  for (const d of [recordingsDir, printDir, modelsDir]) fs.mkdirSync(d, { recursive: true });

  const files: BuiltTree['files'] = {
    // whisper scratch
    orphanOld: writeFile(recordingsDir, 'sermon-1000.wav', 3000, 2 * DAY, now),
    freshOrphan: writeFile(recordingsDir, 'sermon-2000.wav', 1500, 60 * 1000, now),
    referenced: writeFile(recordingsDir, 'sermon-ref.wav', 5000, 3 * DAY, now), // old-LOOKING but live
    inProgress: writeFile(recordingsDir, 'sermon-live.wav', 800, 60 * 1000, now),
    // sacred DB files that must never be touched, even sitting in a cache dir
    dbWal: writeFile(recordingsDir, 'app.db-wal', 200, 5 * DAY, now),
    dbMain: writeFile(recordingsDir, 'bible.db', 400, 5 * DAY, now),
    // export temp
    oldExport: writeFile(printDir, 'export-old.pdf', 4000, 2 * HOUR, now),
    freshExport: writeFile(printDir, 'export-new.pdf', 2500, 60 * 1000, now),
    // abandoned downloads
    oldPartial: writeFile(modelsDir, 'ggml-base.en.bin.part', 12000, 2 * DAY, now),
    freshPartial: writeFile(modelsDir, 'x.part', 100, 60 * 1000, now),
    completeModel: writeFile(modelsDir, 'ggml-base.en.bin', 50000, 2 * DAY, now), // *.bin protected
  };

  const dbFile = path.join(root, 'app.db');
  const db = new BetterSqlite3(dbFile);
  db.exec(
    `CREATE TABLE attachments (
       id TEXT PRIMARY KEY, note_id TEXT, kind TEXT, local_path TEXT NOT NULL,
       remote_url TEXT, duration_ms INTEGER, transcript TEXT, transcribed_at INTEGER, created_at INTEGER
     );`,
  );
  // Store with a file:// scheme to prove path normalization in the cross-check.
  db.prepare(
    `INSERT INTO attachments (id, note_id, kind, local_path, created_at) VALUES (?,?,?,?,?)`,
  ).run('att1', 'note1', 'audio', 'file://' + files.referenced.uri, now);

  return {
    root,
    recordingsDir,
    printDir,
    modelsDir,
    files,
    db,
    referencedUri: files.referenced.uri,
    inProgressUri: files.inProgress.uri,
    now,
  };
}

function categories(t: BuiltTree): CacheCategory[] {
  return [
    {
      id: 'whisper-scratch',
      label: 'x',
      description: 'x',
      roots: () => [t.recordingsDir],
      policy: { maxAgeMs: DAY, disposableWhenIdle: true },
      audioSensitive: true,
      active: true,
    },
    {
      id: 'export-temp',
      label: 'x',
      description: 'x',
      roots: () => [t.printDir],
      policy: { maxAgeMs: HOUR, disposableWhenIdle: true },
      active: true,
    },
    {
      id: 'abandoned-download',
      label: 'x',
      description: 'x',
      roots: () => [t.modelsDir],
      policy: { maxAgeMs: DAY, disposableWhenIdle: true },
      active: true,
      matches: (name) => /\.(part|download|tmp)$/i.test(name),
    },
  ];
}

function guardFor(t: BuiltTree): AudioGuard {
  // Mirror production buildAudioGuard(): attachments refs + in-progress registry.
  const rows = t.db
    .prepare(`SELECT local_path FROM attachments WHERE local_path IS NOT NULL`)
    .all() as { local_path: string }[];
  const keys = new Set<string>();
  for (const row of rows) for (const k of audioKeys(row.local_path)) keys.add(k);
  for (const k of activeRecordingKeys()) keys.add(k);
  return { protectedKeys: keys };
}

const exists = (uri: string) => fs.existsSync(uri);

describe('cleanup sweep — safety + measured shrink', () => {
  let t: BuiltTree;

  beforeEach(() => {
    t = build();
    registerActiveRecording(t.inProgressUri);
  });

  afterEach(() => {
    unregisterActiveRecording(t.inProgressUri);
    try {
      t.db.close();
    } catch {
      /* ignore */
    }
    fs.rmSync(t.root, { recursive: true, force: true });
  });

  it('the production SQL finds the referenced audio path', () => {
    const rows = t.db
      .prepare(`SELECT local_path FROM attachments WHERE local_path IS NOT NULL`)
      .all() as { local_path: string }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].local_path).toContain('sermon-ref.wav');
  });

  it('non-aggressive sweep removes only aged cache and frees the exact bytes', () => {
    const res = sweep({
      fs: nodeCacheFs(),
      now: t.now,
      categories: categories(t),
      aggressive: false,
      audioGuard: guardFor(t),
    });

    // Deleted: old orphan wav (3000) + old export (4000) + old .part (12000)
    expect(res.deletedCount).toBe(3);
    expect(res.freedBytes).toBe(3000 + 4000 + 12000);

    // Aged cache gone
    expect(exists(t.files.orphanOld.uri)).toBe(false);
    expect(exists(t.files.oldExport.uri)).toBe(false);
    expect(exists(t.files.oldPartial.uri)).toBe(false);

    // Fresh cache kept (age policy)
    expect(exists(t.files.freshOrphan.uri)).toBe(true);
    expect(exists(t.files.freshExport.uri)).toBe(true);
    expect(exists(t.files.freshPartial.uri)).toBe(true);

    // SACRED: referenced audio, in-progress capture, DB files, complete model
    expect(exists(t.files.referenced.uri)).toBe(true);
    expect(exists(t.files.inProgress.uri)).toBe(true);
    expect(exists(t.files.dbWal.uri)).toBe(true);
    expect(exists(t.files.dbMain.uri)).toBe(true);
    expect(exists(t.files.completeModel.uri)).toBe(true);
  });

  it('aggressive (manual clear) removes all cache but never protected data', () => {
    const res = sweep({
      fs: nodeCacheFs(),
      now: t.now,
      categories: categories(t),
      aggressive: true,
      audioGuard: guardFor(t),
    });

    // Deleted: orphanOld(3000)+freshOrphan(1500)+oldExport(4000)+freshExport(2500)
    //          +oldPartial(12000)+freshPartial(100)
    expect(res.deletedCount).toBe(6);
    expect(res.freedBytes).toBe(3000 + 1500 + 4000 + 2500 + 12000 + 100);

    // Protected survive even under an aggressive sweep
    expect(exists(t.files.referenced.uri)).toBe(true);
    expect(exists(t.files.inProgress.uri)).toBe(true);
    expect(exists(t.files.dbWal.uri)).toBe(true);
    expect(exists(t.files.dbMain.uri)).toBe(true);
    expect(exists(t.files.completeModel.uri)).toBe(true);

    // The DB sidecars sit in a scanned dir (whisper-scratch, no name filter) so
    // they are candidates that the denylist explicitly rejects. The complete
    // *.bin model is never even a candidate (excluded by the .part-only matcher),
    // which is why its survival is asserted via exists() above, not here.
    const denied = res.skipped.filter((s) => s.reason === 'denylist').map((s) => s.uri);
    expect(denied).toEqual(
      expect.arrayContaining([t.files.dbWal.uri, t.files.dbMain.uri]),
    );
    const guarded = res.skipped.filter((s) => s.reason === 'referenced-audio').map((s) => s.uri);
    expect(guarded).toEqual(
      expect.arrayContaining([t.files.referenced.uri, t.files.inProgress.uri]),
    );

    // No data loss: attachments row intact, referenced file present.
    const count = (t.db.prepare(`SELECT COUNT(*) c FROM attachments`).get() as { c: number }).c;
    expect(count).toBe(1);
  });

  it('reports freed bytes per category', () => {
    const res = sweep({
      fs: nodeCacheFs(),
      now: t.now,
      categories: categories(t),
      aggressive: false,
      audioGuard: guardFor(t),
    });
    expect(res.byCategory['whisper-scratch'].freedBytes).toBe(3000);
    expect(res.byCategory['export-temp'].freedBytes).toBe(4000);
    expect(res.byCategory['abandoned-download'].freedBytes).toBe(12000);
  });
});
