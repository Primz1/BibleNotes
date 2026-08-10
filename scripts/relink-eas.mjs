/**
 * Relink EAS after the Expo project was deleted on expo.dev.
 * Run on a machine already logged into EAS (`npx eas whoami`).
 *
 *   node scripts/relink-eas.mjs
 *
 * Reads SENTRY_AUTH_TOKEN from .env (never prints it).
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const appJsonPath = path.join(root, 'app.json');

function run(cmd, args, { allowFail = false } = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: process.env,
  });
  if (!allowFail && res.status !== 0) {
    process.exit(res.status ?? 1);
  }
  return res.status ?? 0;
}

function readEnvToken() {
  const envPath = path.join(root, '.env');
  if (!fs.existsSync(envPath)) {
    console.error('Missing .env — add SENTRY_AUTH_TOKEN there first.');
    process.exit(1);
  }
  const text = fs.readFileSync(envPath, 'utf8');
  const m = text.match(/^SENTRY_AUTH_TOKEN=(.+)$/m);
  if (!m) {
    console.error('SENTRY_AUTH_TOKEN not found in .env');
    process.exit(1);
  }
  return m[1].trim().replace(/^["']|["']$/g, '');
}

// 1) Drop stale projectId if somehow still present
const app = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
if (app.expo?.extra?.eas?.projectId) {
  delete app.expo.extra.eas;
  if (app.expo.extra && Object.keys(app.expo.extra).length === 1 && app.expo.extra.router) {
    // keep router only
  }
  fs.writeFileSync(appJsonPath, JSON.stringify(app, null, 2) + '\n');
  console.log('Cleared stale extra.eas.projectId from app.json');
} else {
  console.log('app.json has no projectId (good)');
}

// 2) Create / link a new EAS project
run('npx', ['eas-cli', 'init', '--force', '--non-interactive']);

// 3) Confirm
run('npx', ['eas-cli', 'project:info']);

// 4) Restore Sentry auth for source maps (all build environments)
const token = readEnvToken();
for (const environment of ['development', 'preview', 'production']) {
  run(
    'npx',
    [
      'eas-cli',
      'env:create',
      '--name',
      'SENTRY_AUTH_TOKEN',
      '--value',
      token,
      '--environment',
      environment,
      '--visibility',
      'sensitive',
      '--type',
      'string',
      '--scope',
      'project',
      '--non-interactive',
      '--force',
    ],
    { allowFail: true }
  );
}

console.log(`
Done. Next:

  git add app.json && git commit -m "Link new EAS project" && git push
  npx eas build --profile preview --platform android
`);
