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
    name: 'getbible-web.json',
    url: 'https://api.getbible.net/v2/web.json',
    sha256: '731ddc05b7570ac0c525a74e4a49d6da4f922aec18e7e982514a4f88432ad1ac',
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
    name: 'en_kjv.json',
    url: 'https://raw.githubusercontent.com/thiagobodruk/bible/13225a15fa5e3e3043495b0c82df56c3fdfeb7f4/json/en_kjv.json',
    sha256: 'cb31a8aec26786c967e8cd52c325bbbca82a34d4e6c0aec2d2901166f2dec483',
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

function extractZip(archivePath, outputDir) {
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const result = spawnSync('tar', ['-xf', archivePath, '-C', outputDir], {
    cwd: root,
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(
      `Could not extract ${path.basename(archivePath)} with tar: ${result.stderr || result.stdout}`
    );
  }

  const files = fs.readdirSync(outputDir).filter((name) => name.endsWith('.usj'));
  if (files.length !== 66) {
    throw new Error(`Expected 66 USJ files in ${outputDir}, found ${files.length}`);
  }
  console.log(`Extracted ${files.length} books to ${path.relative(root, outputDir)}`);
}

async function main() {
  for (const source of BIBLE_SOURCES) {
    await fetchVerified(source, path.join(bibleSourceDir, source.name));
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
