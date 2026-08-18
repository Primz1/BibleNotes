/**
 * A real Node `fs`-backed CacheFs for tests. This lets the cleanup engine run
 * against an actual temp-directory tree with real byte sizes and mtimes — the
 * same code path used on device, just a different filesystem port. Not a test
 * file itself (see jest `testPathIgnorePatterns`).
 */
import fs from 'node:fs';
import path from 'node:path';

import type { CacheFileStat, CacheFs } from '../fsPort';

export function nodeCacheFs(): CacheFs {
  const listFilesRecursive = (dirUri: string): CacheFileStat[] => {
    const out: CacheFileStat[] = [];
    const walk = (dir: string): void => {
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        try {
          const stat = fs.statSync(full);
          out.push({
            uri: full,
            name: entry.name,
            size: stat.size,
            modifiedMs: stat.mtimeMs,
          });
        } catch {
          /* skip */
        }
      }
    };
    walk(dirUri);
    return out;
  };

  return {
    dirExists(dirUri: string): boolean {
      try {
        return fs.statSync(dirUri).isDirectory();
      } catch {
        return false;
      }
    },
    listFilesRecursive,
    deleteFile(uri: string): void {
      try {
        fs.rmSync(uri, { force: true });
      } catch {
        /* ignore */
      }
    },
    dirSize(dirUri: string): number {
      return listFilesRecursive(dirUri).reduce((sum, f) => sum + f.size, 0);
    },
    fileSize(uri: string): number {
      try {
        return fs.statSync(uri).size;
      } catch {
        return 0;
      }
    },
  };
}
