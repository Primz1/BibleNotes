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

module.exports = config;
