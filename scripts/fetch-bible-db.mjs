/**
 * Fetch the prebuilt bible.db instead of rebuilding it on every CI run.
 *
 * Generating this database parses five whole translations (~155k verses,
 * ~811k Strong's-tagged words) and builds FTS5 indexes. That is fine once on
 * a workstation, but doing it inside every EAS build added 15+ minutes to the
 * critical path. interlinear.db already ships as a release asset; bible.db now
 * does the same, so builds just download it.
 *
 * Rebuild + publish a new one with:
 *   npm run build:bible
 *   gh release create bible-db-v1 assets/bible/bible.db   # or upload via the UI
 *
 * Bump the tag whenever the schema changes so old builds can't pick up a
 * mismatched database.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const outDir = path.join(root, 'assets', 'bible');
const outPath = path.join(outDir, 'bible.db');

export const BIBLE_DB_RELEASE_URL =
  process.env.BIBLE_DB_URL ??
  'https://github.com/Primz1/BibleNotes/releases/download/bible-db-v1/bible.db';

/** Anything smaller than this is a truncated download or an HTML error page. */
const MIN_VALID_BYTES = 40_000_000;

async function main() {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size >= MIN_VALID_BYTES) {
    const mb = (fs.statSync(outPath).size / (1024 * 1024)).toFixed(1);
    console.log(`bible.db already present (${mb} MB) — skipping download.`);
    return;
  }

  fs.mkdirSync(outDir, { recursive: true });
  console.log(`Downloading bible.db from ${BIBLE_DB_RELEASE_URL}`);

  const res = await fetch(BIBLE_DB_RELEASE_URL, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(
      `Download failed: ${res.status} ${res.statusText}. ` +
        `Has bible.db been uploaded to that release tag? ` +
        `Build it with "npm run build:bible" and attach it to the release.`
    );
  }

  // Stream to a temp file so a failure can never leave a half-written db behind.
  const tmp = `${outPath}.download`;
  await fs.promises.writeFile(tmp, Buffer.from(await res.arrayBuffer()));

  const size = fs.statSync(tmp).size;
  if (size < MIN_VALID_BYTES) {
    fs.unlinkSync(tmp);
    throw new Error(
      `Downloaded bible.db is only ${size} bytes — expected at least ` +
        `${MIN_VALID_BYTES}. The release asset is probably missing or truncated.`
    );
  }

  fs.renameSync(tmp, outPath);
  console.log(`Wrote ${outPath} (${(size / (1024 * 1024)).toFixed(2)} MB)`);
}

main().catch((err) => {
  console.error(err.message ?? err);
  // Set the code rather than calling process.exit(): exiting hard while a
  // fetch handle is still open trips a libuv assertion on Windows.
  process.exitCode = 1;
});
