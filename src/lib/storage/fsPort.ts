/**
 * Filesystem port for the cleanup engine. The sweep logic depends only on this
 * small interface so it can run against expo-file-system on device and against
 * Node's `fs` in tests (see __tests__/testCacheFsAdapter.ts) with real byte
 * numbers — never against a hand-mocked fake.
 *
 * expo-file-system is required lazily inside `expoCacheFs` (production only) so
 * importing this module never touches native code in tests / non-native bundles.
 */
import type { Directory as DirectoryType, File as FileType } from 'expo-file-system';

export interface CacheFileStat {
  uri: string;
  name: string;
  /** Size in bytes. */
  size: number;
  /** Last-modified time in ms since epoch (0 when the platform can't report it). */
  modifiedMs: number;
}

export interface CacheFs {
  /** Whether a directory exists (missing dirs are treated as empty, not errors). */
  dirExists(dirUri: string): boolean;
  /** Recursively list every file (not directory) under `dirUri`, one entry each. */
  listFilesRecursive(dirUri: string): CacheFileStat[];
  /** Delete a single file. Must not throw if the file is already gone. */
  deleteFile(uri: string): void;
  /** Total size in bytes of every file under `dirUri` (0 when missing). */
  dirSize(dirUri: string): number;
  /** Size in bytes of a single file (0 when missing). */
  fileSize(uri: string): number;
}

function efs(): { Directory: typeof DirectoryType; File: typeof FileType } {
  // Lazy require: production-only; keeps this module import-safe off-device.
  return require('expo-file-system');
}

/** Production implementation backed by expo-file-system's new File/Directory API. */
export const expoCacheFs: CacheFs = {
  dirExists(dirUri: string): boolean {
    try {
      const { Directory } = efs();
      return new Directory(dirUri).exists;
    } catch {
      return false;
    }
  },

  listFilesRecursive(dirUri: string): CacheFileStat[] {
    const { Directory } = efs();
    const out: CacheFileStat[] = [];
    const walk = (uri: string): void => {
      let dir: DirectoryType;
      try {
        dir = new Directory(uri);
        if (!dir.exists) return;
      } catch {
        return;
      }
      let entries: (DirectoryType | FileType)[];
      try {
        entries = dir.list();
      } catch {
        return;
      }
      for (const entry of entries) {
        if (entry instanceof Directory) {
          walk(entry.uri);
          continue;
        }
        try {
          const info = entry.info();
          out.push({
            uri: entry.uri,
            name: fileName(entry.uri),
            size: info.size ?? entry.size ?? 0,
            modifiedMs: info.modificationTime ?? 0,
          });
        } catch {
          // skip files we can't stat
        }
      }
    };
    walk(dirUri);
    return out;
  },

  deleteFile(uri: string): void {
    try {
      const { File } = efs();
      const file = new File(uri);
      if (file.exists) file.delete();
    } catch {
      // ignore — already gone or not deletable
    }
  },

  dirSize(dirUri: string): number {
    return this.listFilesRecursive(dirUri).reduce((sum, f) => sum + f.size, 0);
  },

  fileSize(uri: string): number {
    try {
      const { File } = efs();
      const file = new File(uri);
      return file.exists ? file.size ?? 0 : 0;
    } catch {
      return 0;
    }
  },
};

function fileName(uri: string): string {
  const clean = uri.replace(/\/+$/, '');
  const idx = clean.lastIndexOf('/');
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}
