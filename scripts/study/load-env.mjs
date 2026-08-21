import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.join(__dirname, '..', '..', '.env');

/**
 * Read `.env` into `process.env` for build-time scripts.
 *
 * Deliberately hand-rolled rather than pulling in `dotenv`: this needs to
 * handle `KEY=value` and nothing more, and a secret-loading path is the last
 * place worth adding a dependency for six lines of parsing.
 *
 * A real environment variable always wins over the file, so CI and one-off
 * overrides keep working — the file is a convenience for local runs, not a
 * source of truth.
 *
 * `.env` is gitignored (.gitignore:69). Keeping API keys here rather than in
 * a shell command means they never reach terminal history, screenshots, or a
 * chat window.
 */
export function loadEnv() {
  if (!fs.existsSync(envPath)) return;
  for (const raw of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    // Tolerate quoted values, and strip the angle brackets people inherit from
    // copy-pasting a <placeholder> — an easy mistake that otherwise surfaces
    // only as an opaque "invalid API key" from the provider.
    value = value.replace(/^['"]|['"]$/g, '').replace(/^<|>$/g, '');
    if (!(key in process.env)) process.env[key] = value;
  }
}
