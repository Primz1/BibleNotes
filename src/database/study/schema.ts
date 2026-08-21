import * as SQLite from 'expo-sqlite';

import { BIBLE_DB_FILENAME } from '@/src/database/bible/version';

/**
 * Opens study.db — the Nave's Topical Bible layer — from the bundled asset.
 *
 * Deliberately not routed through `<SQLiteProvider>` the way bible.db is.
 * bible.db gates the splash screen because nothing in the app works without
 * it; study.db backs one feature nobody has to open on launch, so it opens
 * lazily on first use instead.
 *
 * The asset copy goes through expo-sqlite's own `importDatabaseFromAssetAsync`
 * rather than expo-file-system's `File.copySync`. That is not a style
 * preference — copying with `File` fails at runtime with "Permission is
 * required for this action". expo-sqlite reports its database directory as
 * `context.filesDir.canonicalPath + "/SQLite"`, and `canonicalPath` resolves
 * Android's `/data/user/0/<pkg>` symlink to `/data/data/<pkg>`, while
 * expo-file-system's permission service scopes writes by string-prefixing the
 * *unresolved* path. The two never match, so every write into the SQLite
 * directory is denied. `importDatabaseFromAssetAsync` does the copy natively
 * in Kotlin and never crosses that JS permission layer — it is exactly what
 * SQLiteProvider itself calls.
 *
 * Versioned filename for the same reason as bible.db (see
 * src/database/bible/version.ts): the copy only runs when the target file
 * doesn't already exist, so a schema change needs a new filename to actually
 * reach a device that already extracted the old one.
 */

/**
 * v4 — adds study_topic_roots.
 * v5 — roots recomputed after bible.db v3 fixed the BSB Strong's tagging they
 *      derive from, and thin single-root topics now ship none at all.
 */
export const STUDY_DB_VERSION = 5;
export const STUDY_DB_FILENAME = `study-v${STUDY_DB_VERSION}.db`;

/** Extracted names from earlier versions. Each leftover is ~8 MB. */
const SUPERSEDED_STUDY_FILENAMES = [
  ...Array.from({ length: STUDY_DB_VERSION - 1 }, (_, i) => `study-v${i + 1}.db`),
  'study.db',
];

export async function deleteSupersededStudyDbs(): Promise<void> {
  for (const name of SUPERSEDED_STUDY_FILENAMES) {
    try {
      await SQLite.deleteDatabaseAsync(name);
    } catch {
      // Absent or in use — a stale copy is disk, not correctness.
    }
  }
}

/**
 * Schema alias bible.db is attached under. study.db stores references only —
 * no verse text — so every topic read has to reach into bible.db for the
 * words. Attaching lets that happen as one indexed SQL join instead of a
 * per-reference lookup issued from JavaScript, which is the difference
 * between opening GOD (3,633 references) in milliseconds and in seconds.
 */
export const BIBLE_SCHEMA = 'bible';

let studyDb: SQLite.SQLiteDatabase | null = null;
let openPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export async function getStudyDb(): Promise<SQLite.SQLiteDatabase> {
  if (studyDb) return studyDb;
  if (openPromise) return openPromise;

  openPromise = (async () => {
    try {
      await SQLite.importDatabaseFromAssetAsync(STUDY_DB_FILENAME, {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        assetId: require('../../../assets/bible/study.db'),
      });
      const db = await SQLite.openDatabaseAsync(STUDY_DB_FILENAME);

      // bible.db is already extracted by this point — SQLiteProvider gates the
      // splash screen on it — so the file is guaranteed to exist here.
      //
      // Plain filesystem path, deliberately not a `file:...?mode=ro` URI.
      // URI filenames are only honoured when SQLITE_USE_URI is compiled in;
      // where it isn't, SQLite takes the whole string as a literal filename,
      // finds nothing there, and silently attaches a brand new empty database
      // — every verse would come back null with no error raised. A plain path
      // either finds the file or fails loudly. Read-only is enforced by this
      // module never issuing a write against the attached schema.
      const biblePath = `${SQLite.defaultDatabaseDirectory}/${BIBLE_DB_FILENAME}`;
      await db.execAsync(`ATTACH DATABASE '${biblePath}' AS ${BIBLE_SCHEMA}`);

      // Prove the attach landed on the real database rather than an empty one.
      // Cheap, runs once per launch, and turns a silent data-loss failure into
      // an ordinary error the caller already handles.
      const probe = await db.getFirstAsync<{ n: number }>(
        `SELECT COUNT(*) AS n FROM ${BIBLE_SCHEMA}.verses WHERE translation = 'KJV' LIMIT 1`
      );
      if (!probe || probe.n === 0) {
        throw new Error('Attached Bible database has no KJV verses.');
      }

      studyDb = db;
      return db;
    } catch (e) {
      // Clear the cached promise so a later attempt can retry rather than
      // replaying this rejection for the rest of the session.
      openPromise = null;
      throw e;
    }
  })();

  return openPromise;
}
