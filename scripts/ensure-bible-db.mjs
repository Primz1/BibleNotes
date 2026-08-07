/**
 * Fail fast when the generated bible.db is missing (gitignored).
 * Metro cannot resolve `require('../assets/bible/bible.db')` without it.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = path.join(root, 'assets', 'bible', 'bible.db');

if (!fs.existsSync(dbPath)) {
  console.error(`
Missing ${path.relative(root, dbPath)}

This file is generated and gitignored. Build it before \`expo start\`:

  npm run fetch:bible-sources -- --bible-only
  npm run build:bible
`);
  process.exit(1);
}
