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

module.exports = config;
