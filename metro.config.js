const { getSentryExpoConfig } = require('@sentry/react-native/metro');

/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(__dirname);

// Bundled SQLite + optional web wasm + whisper model assets if ever bundled
config.resolver.assetExts.push('wasm', 'db', 'bin', 'mil');

// whisper.rn pulls Node's `buffer` via safe-buffer; polyfill for Hermes
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  buffer: require.resolve('buffer/'),
};

// Ephemeral Gradle outputs under node_modules crash Metro's Windows watcher (ENOENT on watch).
const gradleBuildBlock = /node_modules[\\/].*[\\/]android[\\/](?:build|\.cxx)[\\/].*/;
const prevBlock = config.resolver.blockList;
if (Array.isArray(prevBlock)) {
  config.resolver.blockList = [...prevBlock, gradleBuildBlock];
} else if (prevBlock instanceof RegExp) {
  config.resolver.blockList = [prevBlock, gradleBuildBlock];
} else if (typeof prevBlock === 'function') {
  config.resolver.blockList = [prevBlock, gradleBuildBlock];
} else {
  config.resolver.blockList = gradleBuildBlock;
}

/**
 * Expo Go bundle (EXPO_GO=1).
 *
 * Expo Go runs a fixed native binary carrying the Expo SDK and nothing else, so
 * the two third-party native modules in this app cannot load there: importing
 * either crashes on startup. Swapping them at resolve time keeps every call
 * site untouched — 26 files import Sentry — and keeps the substitution out of
 * the real builds entirely.
 *
 * What you lose in Expo Go: on-device transcription and crash reporting.
 * Everything else — reading, notes, topics, word study — runs normally, which
 * makes it a usable preview surface on a device you cannot make a build for.
 */
if (process.env.EXPO_GO === '1') {
  const path = require('path');
  const SENTRY_STUB = path.resolve(__dirname, 'src/lib/expoGo/sentryStub.ts');
  const WHISPER_STUB = path.resolve(__dirname, 'src/features/transcription/whisper.ts');
  const base = config.resolver.resolveRequest;

  config.resolver.resolveRequest = (context, moduleName, platform) => {
    if (moduleName === '@sentry/react-native') {
      return { type: 'sourceFile', filePath: SENTRY_STUB };
    }
    // Metro prefers whisper.native.ts on ios/android; force the stub instead.
    if (/(^|[\/])(features[\/])?transcription[\/]whisper$/.test(moduleName)) {
      return { type: 'sourceFile', filePath: WHISPER_STUB };
    }
    return (base ?? context.resolveRequest)(context, moduleName, platform);
  };

  console.log('[metro] EXPO_GO=1 — Sentry and whisper.rn replaced with stubs');
}

module.exports = config;
