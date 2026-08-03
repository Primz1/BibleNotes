import { Directory, File, Paths } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';

/**
 * Published as a versioned GitHub release asset (not bundled) — see
 * ATTRIBUTION.md and the "Database delivery" section of the README.
 * Bump the tag when interlinear.db is rebuilt so old app installs don't
 * silently pick up a mismatched schema.
 */
export const INTERLINEAR_DB_RELEASE_URL =
  'https://github.com/Primz1/BibleNotes/releases/download/interlinear-db-v1/interlinear.db';

const DB_FILENAME = 'interlinear.db';
const MIN_VALID_SIZE_BYTES = 1_000_000;

function interlinearDir(): Directory {
  return new Directory(Paths.document, 'bible');
}

function interlinearDbFile(): File {
  return new File(interlinearDir(), DB_FILENAME);
}

export function isInterlinearDbDownloaded(): boolean {
  try {
    const f = interlinearDbFile();
    return f.exists && (f.size ?? 0) > MIN_VALID_SIZE_BYTES;
  } catch {
    return false;
  }
}

export function interlinearDbSizeLabel(): string {
  try {
    const size = interlinearDbFile().size ?? 0;
    return size > 0 ? `${(size / (1024 * 1024)).toFixed(0)} MB` : '';
  } catch {
    return '';
  }
}

export type InterlinearDownloadProgress = {
  phase: 'downloading' | 'done' | 'error';
  progress: number; // 0-100
};

/**
 * Downloads interlinear.db into app document storage. Safe to call again
 * after a failed attempt — always starts clean rather than resuming, since
 * the file is a single opaque SQLite database.
 */
export async function downloadInterlinearDb(
  onProgress?: (p: InterlinearDownloadProgress) => void
): Promise<void> {
  const dir = interlinearDir();
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });

  const dest = interlinearDbFile();
  if (dest.exists) dest.delete();

  onProgress?.({ phase: 'downloading', progress: 0 });

  const task = File.createDownloadTask(INTERLINEAR_DB_RELEASE_URL, dest, {
    onProgress: ({ bytesWritten, totalBytes }) => {
      if (totalBytes > 0) {
        onProgress?.({
          phase: 'downloading',
          progress: Math.round((bytesWritten / totalBytes) * 100),
        });
      }
    },
  });

  try {
    await task.downloadAsync();
  } catch (e) {
    if (dest.exists) dest.delete();
    onProgress?.({ phase: 'error', progress: 0 });
    throw e;
  }

  if (!dest.exists || (dest.size ?? 0) < MIN_VALID_SIZE_BYTES) {
    if (dest.exists) dest.delete();
    onProgress?.({ phase: 'error', progress: 0 });
    throw new Error('Interlinear download failed or the file is incomplete.');
  }

  onProgress?.({ phase: 'done', progress: 100 });
}

export function deleteInterlinearDbFile(): void {
  const dest = interlinearDbFile();
  if (dest.exists) dest.delete();
}

/** Opens the already-downloaded interlinear.db directly from document storage. */
export async function openInterlinearDbFile(): Promise<SQLite.SQLiteDatabase> {
  const nativeDir = interlinearDbFile().parentDirectory.uri.replace(/^file:\/\//, '');
  return SQLite.openDatabaseAsync(DB_FILENAME, undefined, nativeDir);
}
