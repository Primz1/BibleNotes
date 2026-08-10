# Expo HAS CHANGED

Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing any code.

## Cursor Cloud specific instructions

Church Notes is a **native** Expo SDK 57 app (dev client, not Expo Go). There is a single app; standard scripts live in `package.json` and `README.md` (Scripts table).

### Setup / required generated asset
- The update script runs `npm ci`, then `npm run fetch:bible-sources:eas` + `npm run build:bible` to generate `assets/bible/bible.db` (~83 MB, gitignored). This asset is **required to build/run**: `app/_layout.tsx` statically `require('../assets/bible/bible.db')`, so `expo start`/`expo export` fail to bundle without it. Regenerating takes ~30s; sources are checksum-pinned.
- `interlinear.db` is optional (downloaded on demand at runtime) and is not needed for setup, tests, or the notes flow.
- Node 22 works even though `README.md` says Node 24. `.npmrc` sets `legacy-peer-deps=true`.

### Lint / test / build (all verified working in the cloud VM)
- Typecheck (lint): `npx tsc --noEmit`
- Tests: `npm test` (jest-expo; 63 tests). The Scripture-engine integration suite runs against the real generated `bible.db`.
- Verify the app compiles for its real target: `npx expo export --platform android` (produces the Hermes bundle + bundles `bible.db`).
- Dev server: `npm start` (Metro) — then open on a device/dev client.

### Running the GUI: important environment limits
- **Web target does not work** (`npm run web`). `expo-file-system`'s new `File`/`Directory`/`Paths` API is unsupported on web in SDK 57 and is used at module load in `src/features/settings/store.ts` and `src/features/notes/noteUiStore.ts`, so the router crashes before any screen renders. Additionally `app.json` `web.output: "static"` triggers a Node SSR pass that hits the same crash. Do not rely on web to validate changes.
- **The Android emulator cannot boot in this Cloud VM.** Even with `/dev/kvm` present and reported usable, the Android guest kernel hangs during boot (no kernel output, `adb` stays `offline`) under the nested-virtualization environment — reproduced with both `google_apis` and AOSP `default` android-35 x86_64 images. So the GUI cannot be exercised inside the VM. Validate changes via `tsc`, `npm test`, and `expo export --platform android`; run the actual UI on a physical Android device or an external emulator (`npx expo run:android`, the documented primary flow).
