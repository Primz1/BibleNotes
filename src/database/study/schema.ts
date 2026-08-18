import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import * as SQLite from 'expo-sqlite';

/**
 * Opens study.db — the Nave's Topical Bible layer — the same way bible.db is
 * opened: copied out of the bundled asset once, then reused.
 *
 * Deliberately not routed through `<SQLiteProvider>` the way bible.db is.
 * bible.db gates the splash screen because nothing in the app works without
 * it; study.db backs one feature that nobody has to open on launch, so there
 * is no reason to hold the splash for it. It opens lazily, on first use.
 *
 * Versioned filename for the same reason as bible.db (see
 * src/database/bible/version.ts): `SQLiteProvider`'s asset copy — and the
 * manual copy below — only runs when the target file doesn't already exist,
 * so a schema change needs a new filename to actually reach a device that
 * already extracted the old one.
 */

export const STUDY_DB_VERSION = 1;
export const STUDY_DB_FILENAME = `study-v${STUDY_DB_VERSION}.db`;

let studyDb: SQLite.SQLiteDatabase | null = null;
let openPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function copyAssetIfNeeded(): Promise<void> {
  const dest = new File(SQLite.defaultDatabaseDirectory, STUDY_DB_FILENAME);
  if (dest.exists) return;

  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const asset = Asset.fromModule(require('../../../assets/bible/study.db'));
  await asset.downloadAsync();
  if (!asset.localUri) {
    throw new Error('study.db bundled asset has no local URI after downloadAsync.');
  }

  const source = new File(asset.localUri);
  source.copySync(dest, { overwrite: true });
}

export async function getStudyDb(): Promise<SQLite.SQLiteDatabase> {
  if (studyDb) return studyDb;
  if (openPromise) return openPromise;

  openPromise = (async () => {
    await copyAssetIfNeeded();
    const db = await SQLite.openDatabaseAsync(STUDY_DB_FILENAME);
    studyDb = db;
    return db;
  })();

  return openPromise;
}
