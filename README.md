# Church Notes

Offline-first sermon and Bible notes built with Expo SDK 57. Notes, recordings,
transcripts, Scripture search, and reference extraction work on-device.

## Requirements

- Node.js 24
- npm
- Android Studio for local Android development
- A development or EAS build (Whisper and the other native modules do not run
  in Expo Go)

Keep the working tree outside OneDrive, Dropbox, or another live-sync folder.
Those tools can lock or partially synchronize Git and SQLite files.

## Fresh clone

```sh
npm ci
npm run fetch:bible-sources
npm run build:bible
npm run build:interlinear
npx expo prebuild --clean
npx expo run:android
```

`fetch:bible-sources` downloads commit-pinned or release-pinned public-domain
inputs into the ignored `raw/` directory and verifies every archive/file with
SHA-256. The generated databases are ignored by Git:

- `assets/bible/bible.db` — core offline Bible, bundled with the app
- `assets/bible/interlinear.db` — optional original-language data

## Database delivery

Generated `.db` files are never committed to normal Git history.

- EAS fetches the pinned Bible sources before dependency installation and
  generates/validates `bible.db` after dependencies are installed.
- `interlinear.db` is published as a versioned public GitHub release asset and
  downloaded only when the user enables Interlinear.

See [ATTRIBUTION.md](ATTRIBUTION.md) for source and license details.

## Useful checks

```sh
npx tsc --noEmit
npx expo-doctor
```

Release profiles, EAS Update channels, environment variables, and publishing
steps are documented here as they are configured during launch hardening.
