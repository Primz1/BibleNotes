# Church Notes — Hardening & Launch Prep v2 (Cursor tasks)

> Updated to the real codebase (Expo SDK 57, schema v3, whisper.rn pipeline shipped, lists on FlatList, one git commit). Hand to Cursor **one task at a time**, in order. Follow `.cursorrules`. Tasks 0–1 come before everything — they protect the work you've already done.

## Ground rules
- Obey `.cursorrules`. Don't regress safe-area, tokens, async SQLite, accent-is-Scripture-only.
- TypeScript strict; tests alongside code.
- Reference the real modules named below; don't invent parallel ones.

---

## Task 0 — Version control & backup (DO FIRST — this is the emergency)
**Why:** Weeks of work sit uncommitted on a OneDrive path with a single "Initial commit." No history, no remote, no rollback. One conflict or bad reset loses it.
**Build / do:**
- Add the provided **`.gitignore`** at repo root. Confirm `node_modules/` and the large `assets/**/*.db` + `_bible_copy_for_align.db` are ignored (`git status` should not list them).
- If native `/android` has no hand edits, keep it ignored (CNG). Otherwise adjust per the `.gitignore` comment.
- Make a real commit of the source, then **push to a private GitHub remote**.
- Decide DB delivery for CI: **Git LFS** for the generated `.db` assets, or an `eas-build-pre-install` hook that runs `build:bible` / `build:interlinear`. Document the choice in the README.
**Accept:** `git status` is clean of `node_modules` and DBs; source is pushed to a private remote; a fresh clone + `npm i` + build scripts reproduces the app.
> Human note: strongly consider moving the repo **out of the OneDrive folder** — OneDrive syncing a live git working tree causes binary conflicts and corrupt states.

## Task 1 — Bundle size & asset hygiene
**Why:** ~180 MB first-launch copy, and a ~86 MB build-scratch DB risks shipping inside the binary.
**Build:**
- Ensure `_bible_copy_for_align.db` is excluded from the app bundle (not just git) — remove from `assets/` or the bundling glob so it can't ship.
- Audit which `.db` files are actually bundled vs. generated scratch; only `bible.db` + `interlinear.db` should ship.
- **Evaluate download-on-demand for `interlinear.db` (~89 MB)** the way Whisper models already download — most users won't use interlinear, and deferring it could roughly halve install size. If deferred, gate the interlinear toggle behind a one-time download with progress.
- Measure the final release binary/install size before and after.
**Accept:** Scratch DB cannot ship; documented, measured install size; interlinear either justified as bundled or moved to on-demand.

## Task 2 — Scripture engine unit tests (highest code-quality priority)
**Goal:** Lock the parser/extraction — deterministic and most visible when wrong.
**Build:** `jest-expo` setup + table-driven tests for:
- `parseReference` (typed) and the spoken-form parser (`"John chapter three verse sixteen"`, `"first Corinthians thirteen four through seven"`, `"Romans eight twenty-eight"`), including malformed → null.
- **Validation against `bible.db` bounds** — out-of-range refs (`Romans 8:99`) rejected, not emitted.
- `verses_fts` quotation recovery: cited-less quote matched; near-miss below threshold not matched; dedupe vs. explicit refs.
- Search jump-to-reference parsing (`jn 3:16` etc.) in `app/(tabs)/search.tsx`.
**Accept:** Suite passes; out-of-range and malformed inputs provably rejected.

## Task 3 — Crash reporting + error boundaries + graceful failures
**Goal:** See real-device failures; never white-screen.
**Build:**
- **Sentry** (`@sentry/react-native`, Expo config plugin), production-gated, scrubbing note content + audio.
- Root **error boundary** with an in-voice fallback ("Something went wrong — your notes are safe on this device").
- Wrap the named fragile paths with recovery UI (retry, never crash): `whisper.ts` transcribe (`transcribeData`), Whisper **model download** (`whisperModels.ts`), **translation** handling, the **migration runner**, and `expo-audio` record/playback in `AudioRecorder.tsx` / `SermonAudioPanel`.
**Accept:** Forced errors in each path show a friendly recoverable UI and report to Sentry in a prod build.

## Task 4 — Migration hardening (schema v3 is "idempotent-ish")
**Goal:** Upgrades never lose data. "Idempotent-ish" is the phrase that becomes a data-loss bug.
**Build:**
- Make every migration in `src/database/` **strictly idempotent** and transaction-wrapped, keyed off `PRAGMA user_version`.
- Tests: seed a DB at v2, open → assert clean migrate to v3 with notes/folders/tags/`note_references` intact (incl. the reference backfill); assert a failing migration rolls back and leaves the DB untouched.
**Accept:** v2→v3 preserves all data; a failing step is atomic.

## Task 5 — FlashList migration
**Goal:** Smooth scroll at real volume. Lists are on FlatList/SectionList today.
**Build:**
- Move to **FlashList v2** (no `estimatedItemSize`) on: Notes list (`app/(tabs)/index.tsx`), Search results, Bible chapter, and Scripture Index (`app/scripture-index.tsx`).
- Memoize rows (`NoteListItem`), stable keys, `getItemType` for the grouped/section screens.
**Accept:** 60fps, no blank cells, scrolling a full chapter and a seeded notes list on a mid-range Android.

## Task 6 — Accessibility (a real feature for this audience)
**Goal:** Older / low-vision congregants can use it.
**Build:**
- Support OS **dynamic type** in the Bible reader and note body (scale Literata; verify layout at max size).
- `accessibilityLabel` / `accessibilityRole` on all icon-only controls: `ThemeToggle`, translation picker, pane icon-pill switcher, Notes header book icon, FAB.
- Contrast check both themes (≥ 4.5:1); confirm screen-reader focus order.
**Accept:** VoiceOver/TalkBack reads a note and a chapter coherently; text scales to the largest OS setting without clipping.

## Task 7 — Screen state audit
**Goal:** Every screen handles empty / loading / error / offline in the plain voice.
**Build:** Walk Notes, editor, Bible, Search, Scripture Index, Settings, sync/sign-in. Fill missing states; keep `InkSpinner`/`TranscriptionProgress` usage as-is per the UX skill; skeletons over spinners where possible.
**Accept:** Each screen renders correctly empty, loading, on error, and offline.

## Task 8 — Sync decision (finish it or fence it)
**Goal:** The PocketBase last-write-wins sketch shouldn't look half-broken at launch.
**Build (pick one, then implement):**
- **A — Fence for v1:** clearly present sync/account as "Local only for now," disable the half-wired upsert path so nothing implies broken cloud, keep anonymous/local as the default story.
- **B — Finish it:** complete the `src/features/sync/store.ts` upsert into a real last-write-wins sync with conflict handling + status states, and test two-device convergence.
**Accept:** No UI implies a working feature that isn't; whichever path, the behavior matches the copy.

## Task 9 — App config, permissions & iOS project
**Goal:** Store-submittable native config on both platforms (no `ios/` exists yet).
**Build:**
- Generate the iOS project via `expo prebuild` and confirm it builds.
- In `app.config`: bundle IDs (`com.churchnotes.app`), version/build, icon, splash, plugins (sqlite, safe-area, image, sentry, whisper, audio).
- **Permission strings** in plain language: `NSMicrophoneUsageDescription`, `NSSpeechRecognitionUsageDescription`, Android record-audio ("Record sermons to transcribe them on your device").
**Accept:** Dev builds run on iOS and Android; permission prompts show correct copy.

## Task 10 — EAS build, update & DB delivery
**Goal:** Reproducible builds + OTA. (Native modules → dev/EAS builds only, no Expo Go.)
**Build:**
- `eas.json` with `development` / `preview` / `production` profiles.
- Wire the Task-0 DB delivery (LFS or pre-install hook) into EAS so the bundled DBs exist on the build machine.
- **EAS Update** channels per profile for JS-only fixes.
- README build steps.
**Accept:** `eas build --profile preview` produces an installable build **with the Bible DBs present**; an EAS Update reaches it.

## Task 11 — Privacy policy draft
**Build:** `PRIVACY.md` — on-device data + transcription, opt-in cloud (transcript text only, never audio), Sentry crash data, and WEB/WEBBE/BSB/ASV/KJV public-domain attributions (mirror `ATTRIBUTION.md`).
**Accept:** Accurate policy matching real behavior, ready for the store forms.

---

## Human-only (NOT Cursor)
- Move repo off OneDrive; create the GitHub remote; set up Apple/Google developer accounts.
- QA on a mid-range physical Android with a seeded DB + a real ~40-min recording.
- Beta via TestFlight + Play internal testing with real pastors/note-takers.
- Store listings, data-safety/privacy forms, screenshots, submission.

## Suggested order
**0 → 1 → 2 → 3 → 4 → 5 → 7 → 6 → 8 → 9 → 10 → 2(E2E later) → 11.**
Protect the work (0), shed dead weight (1), then harden core + failures (2–4), then perf/UX (5–7), then the product decisions and release train (8–11). New features (prayer *tracker*, audio timestamps, share-as-image) come only after 0–7 are green.
