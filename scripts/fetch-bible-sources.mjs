/**
 * Fetch immutable/checksummed source data used by the SQLite builders.
 *
 * Usage:
 *   node scripts/fetch-bible-sources.mjs
 *   node scripts/fetch-bible-sources.mjs --bible-only
 *
 * Sources are stored under raw/ (gitignored and outside the app asset tree).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const bibleSourceDir = path.join(root, 'raw', 'bible');
const downloadDir = path.join(root, 'raw', 'downloads');
const bsbDir = path.join(root, 'raw', 'bsb');
const bibleOnly = process.argv.includes('--bible-only');

const BIBLE_SOURCES = [
  {
    // eBible's USFX, not the getbible JSON: the JSON is a 2012 snapshot with no
    // <wj> markup and a decade of missing corrections.
    name: 'eng-web.usfx.xml',
    url: 'https://raw.githubusercontent.com/seven1m/open-bibles/f257a3559025c3f873b48a75019f53a9354ed7de/eng-web.usfx.xml',
    sha256: '5ffa2626f170a109a4a96afc90775c06f0821cb4ba81ed34e63663e085708d68',
  },
  {
    name: 'eng-gb-webbe.usfx.xml',
    url: 'https://raw.githubusercontent.com/seven1m/open-bibles/f257a3559025c3f873b48a75019f53a9354ed7de/eng-gb-webbe.usfx.xml',
    sha256: 'f12734398614d77d8a124332c23250c1bee89ba79c1425add523b0e17675457e',
  },
  {
    name: 'eng-bsb.usfx.xml',
    url: 'https://raw.githubusercontent.com/seven1m/open-bibles/f257a3559025c3f873b48a75019f53a9354ed7de/eng-bsb.usfx.xml',
    sha256: '7bf75004ecbc8901f179bd36078cf48fa4eb34cb2894791342ac840bcbf586fb',
  },
  {
    name: 'eng-asv.zefania.xml',
    url: 'https://raw.githubusercontent.com/seven1m/open-bibles/f257a3559025c3f873b48a75019f53a9354ed7de/eng-asv.zefania.xml',
    sha256: 'ef20ebf6b56bf1e3dfab949af55e83ff5887565ed24aeecd51da7a45210914bf',
  },
  {
    // OSIS carries <q who="Jesus"> and keeps the {supplied} words the JSON
    // edition lost to brace-stripping.
    name: 'eng-kjv.osis.xml',
    url: 'https://raw.githubusercontent.com/seven1m/open-bibles/f257a3559025c3f873b48a75019f53a9354ed7de/eng-kjv.osis.xml',
    sha256: 'eeeae647fc28360ce47f9c0d5cc3b397b7fdd9913fe53dc9f44eb6deee50e253',
  },
  {
    // The only public-domain KJV carrying per-word Strong's tagging. The eBible
    // OSIS above has none at all — zero <w> elements — which is why KJV shipped
    // untagged. CrossWire moved this to GitLab in 2023; pinned to the last
    // commit (2023-07-26) because the repo carries no tags.
    //
    // Its text, tagging and red-letter are taken together on purpose: the tags
    // describe the words of *this* digitization, and aligning them onto eBible's
    // would mean guessing, which is exactly how BSB's tagging got scrambled.
    name: 'eng-kjv-crosswire.osis.xml',
    url: 'https://gitlab.com/crosswire-bible-society/kjv/-/raw/d490be7e34762deb2c76cb2c1306d4808e27890d/kjv.osis.xml',
    sha256: '4bcbfe45722fca396adbeac9c81025bbb173cb1e30296da90864f0400cb0e3f5',
  },
  {
    name: 'strongs-greek.json',
    url: 'https://raw.githubusercontent.com/openscriptures/strongs/0acd2f251c2d35ff8db2dece4e0593979d3ac223/greek/strongs-greek-dictionary.js',
    sha256: '7624ee738ae47e80f1a352223e28a26d011c9cd4898822cee52f47a010c04efd',
  },
  {
    name: 'strongs-hebrew.json',
    url: 'https://raw.githubusercontent.com/openscriptures/strongs/0acd2f251c2d35ff8db2dece4e0593979d3ac223/hebrew/strongs-hebrew-dictionary.js',
    sha256: '5ce6aeed551c709f49bcfa341cadf2f34bc7599b85d9de9e6ac2ecbf60fc3739',
  },
];

/**
 * BSB's USFM edition, used only as a words-of-Christ donor — its verse text is
 * never stored. Kept out of BSB_ARCHIVES so `--bible-only` still gets it:
 * red-letter is part of the Bible build, not the interlinear extra.
 */
const RED_LETTER_ARCHIVES = [
  {
    name: 'BSB_usfm.zip',
    url: 'https://github.com/BSB-publishing/bsb2usfm/releases/download/v5.4/BSB_usfm.zip',
    sha256: '204236da7f2e2b81b41c02c2568b86a9722b690929ca037f00d8c7213ec7778f',
    outputDir: 'bsb_usfm',
  },
];

const BSB_ARCHIVES = [
  {
    name: 'BSB_int_usj.zip',
    url: 'https://github.com/BSB-publishing/bsb2usfm/releases/download/v5.4/BSB_int_usj.zip',
    sha256: '3821b1c2248f192094b83e4065d824bb4f34d197cdc3fcd90d5e99ee2913533c',
    outputDir: 'int_usj',
  },
  {
    name: 'BSB_full_strongs_usj.zip',
    url: 'https://github.com/BSB-publishing/bsb2usfm/releases/download/v5.4/BSB_full_strongs_usj.zip',
    sha256: '86ac8abd0690a75d251e67a7b56633035759a03ea8a2c6aedd34cdf4f13d4b6c',
    outputDir: 'full_strongs_usj',
  },
];

async function sha256(filePath) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
}

async function fetchVerified(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });

  if (fs.existsSync(destination)) {
    const existingHash = await sha256(destination);
    if (existingHash === source.sha256) {
      console.log(`Verified ${path.relative(root, destination)}`);
      return;
    }
    fs.unlinkSync(destination);
  }

  const partial = `${destination}.part`;
  if (fs.existsSync(partial)) fs.unlinkSync(partial);

  console.log(`Downloading ${source.name}…`);
  const response = await fetch(source.url, { redirect: 'follow' });
  if (!response.ok || !response.body) {
    throw new Error(`Download failed (${response.status}) for ${source.url}`);
  }

  try {
    await pipeline(Readable.fromWeb(response.body), fs.createWriteStream(partial));
    const downloadedHash = await sha256(partial);
    if (downloadedHash !== source.sha256) {
      throw new Error(
        `Checksum mismatch for ${source.name}: expected ${source.sha256}, got ${downloadedHash}`
      );
    }
    fs.renameSync(partial, destination);
  } finally {
    if (fs.existsSync(partial)) fs.unlinkSync(partial);
  }
}

function extractZip(archivePath, outputDir, extension = '.usj') {
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  // Paths are relative to `root`: bsdtar on Windows reads a leading "C:" as a
  // remote host and fails with "Cannot connect to C:".
  const rel = path.relative(root, archivePath);
  const relOut = path.relative(root, outputDir);

  // tar handles most zips, but not all of them — Windows' bsdtar rejects some
  // archives outright. Try it, then fall back to unzip before giving up, so
  // this works on a bare Windows box and on CI alike.
  const attempts = [
    ['tar', ['-xf', rel, '-C', relOut]],
    ['unzip', ['-oq', rel, '-d', relOut]],
  ];
  const failures = [];
  let extracted = false;
  for (const [cmd, args] of attempts) {
    const result = spawnSync(cmd, args, { cwd: root, encoding: 'utf8' });
    if (result.status === 0) {
      extracted = true;
      break;
    }
    failures.push(`${cmd}: ${(result.stderr || result.stdout || result.error?.message || 'failed').trim()}`);
  }
  if (!extracted) {
    throw new Error(
      `Could not extract ${path.basename(archivePath)}. ${failures.join(' | ')}`
    );
  }

  const files = fs.readdirSync(outputDir).filter((name) => name.endsWith(extension));
  if (files.length !== 66) {
    throw new Error(
      `Expected 66 ${extension} files in ${outputDir}, found ${files.length}`
    );
  }
  console.log(`Extracted ${files.length} books to ${path.relative(root, outputDir)}`);
}

async function main() {
  for (const source of BIBLE_SOURCES) {
    await fetchVerified(source, path.join(bibleSourceDir, source.name));
  }

  for (const source of RED_LETTER_ARCHIVES) {
    const archivePath = path.join(downloadDir, source.name);
    await fetchVerified(source, archivePath);
    extractZip(archivePath, path.join(bibleSourceDir, source.outputDir), '.usfm');
  }

  if (!bibleOnly) {
    for (const source of BSB_ARCHIVES) {
      const archivePath = path.join(downloadDir, source.name);
      await fetchVerified(source, archivePath);
      extractZip(archivePath, path.join(bsbDir, source.outputDir));
    }
  }

  console.log(bibleOnly ? 'Bible sources ready.' : 'Bible and interlinear sources ready.');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
