# Church Notes

Offline-first sermon and Bible notes app built with Expo SDK 57. Notes, recordings,
transcripts, Scripture search, and reference extraction all work on-device — no
network required for core use.

A note is a document of typed blocks (headings, bullets, checklists, quotes,
sections, audio, links), not a plain-text blob. Scripture references are
first-class data — `book / chapter / verse / translation` — never raw verse
text, so switching translations re-renders every reference in place without
touching note content.

## Features

- **Structured block editor** — headings, paragraphs, bullets, checklists,
  quotes, collapsible sections, note-to-note links, and audio blocks.
- **Live Scripture references** — type a reference like `John 3:16` and it
  becomes a tappable, collapsible verse widget resolved against the bundled
  Bible database.
- **Bible reader** — dedicated tab and a resizable split-screen panel next to
  the note editor, with translation switching.
- **Full-text search** — instant, offline search across notes and verses via
  SQLite FTS5.
- **Interlinear & lexicon** — original-language (Greek/Hebrew) tokens with
  Strong's numbers, lemmas, and definitions, tap-to-define on any word.
- **Sermon audio & transcription** — record or import audio, transcribe
  on-device with Whisper, and auto-detect Scripture references in the
  transcript.
- **Folders, tags, and favorites** — nested folders and many-to-many tags for
  organizing notes.
- **Sermon templates** — pre-structured block layouts (Sunday Morning, Bible
  Study, Small Group, Prayer, etc.).
- **Export** — share notes out as PDF or Markdown.
- **Optional sync** — PocketBase-backed sync layer; the app is fully
  functional with it off.

## Tech stack

| Layer | Technology |
|---|---|
| Runtime | Expo SDK 57 (dev client — not Expo Go) |
| Language | TypeScript (strict) |
| Navigation | Expo Router (file-based) |
| State | Zustand, one store per feature slice |
| Local data | `expo-sqlite` — `app.db` (writable) + bundled read-only `bible.db` / `interlinear.db` |
| Search | SQLite FTS5 |
| Transcription | `whisper.rn` (on-device Whisper) |
| Icons / fonts | `lucide-react-native`, Google Fonts via `expo-font` |
| Error tracking | Sentry (`@sentry/react-native`) |
| Sync backend (optional) | PocketBase |

## Project structure

```
app/                   Expo Router screens (tabs, note editor, settings)
src/
  components/          Shared, presentational UI
  features/            One folder per feature slice (bible, notes, lexicon,
                        interlinear, transcription, sermon, search, sync, …)
  database/
    app/                app.db schema, migrations, queries
    bible/              bible.db read-only queries
    interlinear/         interlinear.db read-only queries
  services/             Cross-cutting concerns (export, etc.)
  theme/                Design tokens + theme provider
  types/                Shared TypeScript types (blocks, models)
  utils/                parseReference, bookNames, id, search query helpers
assets/bible/          Bundled bible.db / interlinear.db (generated, gitignored)
scripts/               Bible data fetch + database build scripts
raw/                   Pinned raw source data for the build scripts (gitignored)
```

## Requirements

- Node.js 24
- npm
- Android Studio for local Android development
- A development or EAS build (Whisper and other native modules do not run in
  Expo Go)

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

## Scripts

| Command | Purpose |
|---|---|
| `npm start` | Start the Metro dev server |
| `npm run android` | Build and run on Android |
| `npm run ios` | Build and run on iOS |
| `npm run web` | Run the web target |
| `npm run fetch:bible-sources` | Download and verify raw Bible/lexicon sources |
| `npm run build:bible` | Build `assets/bible/bible.db` (then upload to the `bible-db-v1` release) |
| `npm run fetch:bible-db` | Download the prebuilt `bible.db` (what CI does) |
| `npm run build:interlinear` | Build `assets/bible/interlinear.db` |
| `npm run check:contrast` | Headless WCAG contrast check for `src/theme/tokens.ts` |

## Database delivery

Generated `.db` files are never committed to normal Git history.

- `bible.db` (~83 MB) is bundled with the app, but is **not** built during
  CI. Building it parses five translations and builds FTS indexes — fine
  once locally, but it added 15+ minutes to every EAS build. Instead build
  it once (`npm run build:bible`) and upload it to a GitHub release tagged
  `bible-db-v1`; the `eas-build-post-install` hook downloads it.
- `interlinear.db` (~90 MB) is **not** bundled. After running
  `build:interlinear`, upload it as an asset on a GitHub release tagged to
  match `INTERLINEAR_DB_RELEASE_URL` in
  [`src/database/interlinear/download.ts`](src/database/interlinear/download.ts)
  (currently `interlinear-db-v1`). The app downloads it on demand, once, the
  first time a user turns on Interlinear (in the Bible reader or Settings →
  Study data), and stores it in app document storage.

Deferring `interlinear.db` roughly halves the first-launch app-storage
footprint. Measured (not estimated) release build, `arm64-v8a` only —
the architecture virtually all modern Android phones use —
via `expo prebuild --platform android && cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`:

- **~93.9 MB** app-only install (`app-release.apk`, single-ABI), versus
  ~180 MB before both databases were bundled in the app.
- A `assembleRelease` with no ABI filter produces a universal APK bundling
  all four architectures (~167 MB) — that's not what a real device
  downloads; Google Play (or `bundleRelease` + Play App Signing) delivers
  only the one architecture a device needs, hence measuring the
  single-ABI number above instead.

This had to be measured from a working tree *outside* OneDrive —
building locally from a OneDrive-synced folder consistently failed with a
native-build ninja error (`manifest 'build.ninja' still dirty after 100
tries`), the same class of issue OneDrive's background sync already causes
for git (see the note above about keeping the working tree outside a
live-sync folder). Moving the repo to a non-synced path resolved it.

See [ATTRIBUTION.md](ATTRIBUTION.md) for the full list of bundled data sources
and licenses (public-domain translations and lexicons only — no copyrighted
Bible text is shipped).

## Useful checks

```sh
npx tsc --noEmit
npx expo-doctor
```

## License

App code is MIT-licensed — see [LICENSE](LICENSE). Bundled Bible and lexicon
data is public domain; see [ATTRIBUTION.md](ATTRIBUTION.md) for sources.
