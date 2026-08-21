import { deleteDatabaseAsync } from 'expo-sqlite';

/**
 * Which build of the bundled Bible database the app expects.
 *
 * `SQLiteProvider`'s `assetSource` copies out of assets **only when the target
 * file doesn't already exist** — `forceOverwrite` defaults to false, and
 * turning it on would re-copy 87 MB on every single launch. So the extracted
 * filename carries the version instead: bump this and the next launch sees no
 * matching file, extracts the new one, and the old copy is deleted.
 *
 * Bump this whenever `assets/bible/bible.db` changes in a way the app needs to
 * see — a new table, corrected text, a new translation. Forgetting to is
 * exactly how red-letter shipped invisible: the APK held the new database
 * while the device kept reading the old extracted copy.
 *
 * v2 — adds `red_letter_spans`; WEB and KJV re-sourced from USFX/OSIS.
 * v3 — BSB tagging rebuilt from the Berean USJ after the old USFX tags proved
 *      scrambled (Genesis 1:1 marked "God" as H8064, "heavens"); KJV re-sourced
 *      from CrossWire and tagged for the first time; `verse_words` gains
 *      `translation` and character offsets into `verses.text`.
 * v4 — verse_words becomes WITHOUT ROWID. Same data, 18.2 MB smaller: the
 *      implicit primary-key index was storing (verse_id, position) a second
 *      time and measured 22.2 MB on its own.
 * v5 — strongs gains sort_key and letter, the folded transliteration used by
 *      the Words browse. Sorting them in the app cost ~200,000 Unicode
 *      normalisations before the screen could paint.
 */
export const BIBLE_DB_VERSION = 5;

export const BIBLE_DB_FILENAME = `bible-v${BIBLE_DB_VERSION}.db`;

/** Extracted names from earlier versions, newest first. */
const SUPERSEDED_FILENAMES = [
  ...Array.from({ length: BIBLE_DB_VERSION - 1 }, (_, i) => `bible-v${i + 1}.db`),
  // Pre-versioning name.
  'bible.db',
];

/**
 * Reclaim the space held by superseded copies.
 *
 * Each one is ~87 MB, so leaving them behind would quietly cost a user
 * hundreds of megabytes across a few updates. Read-only and fully
 * regenerable, so deletion is safe; failures are ignored because a stale file
 * is a disk-space problem, not a correctness one.
 */
export async function deleteSupersededBibleDbs(): Promise<void> {
  for (const name of SUPERSEDED_FILENAMES) {
    try {
      await deleteDatabaseAsync(name);
    } catch {
      // Not present, or in use — either way there is nothing to do.
    }
  }
}
