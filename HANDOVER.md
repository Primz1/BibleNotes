# Church Notes — Handover

**Written:** 2026-08-22. **Repo:** `C:\Users\thepa\dev\church-notes` → `github.com/Primz1/BibleNotes`, branch `integrate/up-to-date-apk`.

Read this before touching anything. Several things in this repo look wrong until you know why they are that way, and most of them have already caused a shipped bug at least once.

There is an older `HANDOVER-study-enrichment.md` in the repo root. It is still broadly accurate about architecture and design rules but **predates** everything in §2 below — where they disagree, this file wins.

---

## 0. State of the tree — read first

Branch `integrate/up-to-date-apk`, pushed and matching origin as of `4784b68`.

```
6f8df6e  Make scripture references inline nodes, and open them without the reader   ← NOT mine (see §7)
4784b68  Preload the lexicon, restructure the model rows, add an Expo Go path
07a35f8  Set Android versionCode and iOS buildNumber explicitly
af79ea6  Precompute the lexicon browse order; fix rail lag and shake
1d5ac7c  Shrink bible.db by 18 MB, bound transcription cache
aa0bbdb  Fix BSB Strong's tagging, add KJV tagging, add lexicon browse
```

**~25 files are uncommitted**, and they are a mix of two people's work (see §7). `git status` before you start.

Verified green at time of writing: `npx tsc --noEmit` → 0 errors. `npx jest` → **29 suites, 372 tests**. Release APK builds and installs.

### Versions

| | Value | Notes |
|---|---|---|
| app version | `1.0.0` | `app.json` |
| `android.versionCode` | `1` | Set explicitly. **EAS ignores it** — `eas.json` has `appVersionSource: "remote"`, so EAS tracks it server-side. The local value only governs local Gradle builds. |
| `BIBLE_DB_VERSION` | **5** | `src/database/bible/version.ts` |
| `STUDY_DB_VERSION` | **5** | `src/database/study/schema.ts` |

---

## 1. The traps. Do not re-learn these.

### 1a. `.db` files are build artifacts and are not in git

```
.gitignore:46 → assets/**/*.db
```

`bible.db` (119 MB) and `study.db` (11 MB) do not arrive with a clone. Regenerate:

```bash
npm run fetch:bible-sources   # downloads + sha256-verifies the raw sources
npm run build:bible           # then bible.db
npm run build:study           # then study.db (needs bible.db to exist)
```

`build:study` reads `bible.db`, so order matters. **`build:bible` regenerates from scratch every time** — hand-editing a shipped `.db` is silently destroyed on the next build.

### 1b. `android/` is also gitignored — this is a managed Expo workflow

```
.gitignore:15 → /android/
```

A fresh clone needs `npx expo prebuild` before it can build at all. **Anything you edit under `android/` is erased by the next prebuild.** I made that mistake: a `colorAccent` fix in `android/app/src/main/res/values/colors.xml` exists only on this machine and will vanish. If you need native theme values to persist, they must go in an Expo config plugin.

### 1c. A changed `.db` does not reach a device that already has one

`importDatabaseFromAssetAsync` copies **only when the target file does not exist**. So the extracted filename carries the version — `bible-v5.db`, `study-v5.db`.

**Bump the version constant whenever the database content changes.** Forgetting is how red-letter once shipped completely invisible: correct data in the APK, device still reading the old copy. `deleteSupersededBibleDbs()` / `deleteSupersededStudyDbs()` reclaim the old files and are wired at `app/_layout.tsx:155`.

Cost of a bump: every device re-extracts ~130 MB once. Don't bump casually.

### 1d. Never write into the SQLite directory with `expo-file-system`

`File.copySync` into it fails with *"Permission is required for this action."* expo-sqlite reports its directory via `canonicalPath`, which resolves Android's `/data/user/0/<pkg>` symlink to `/data/data/<pkg>`, while expo-file-system's permission check string-prefixes the **unresolved** path. They never match. Use `SQLite.importDatabaseFromAssetAsync`, which copies natively.

### 1e. Structural database checks cannot detect wrong data

This is the single most important lesson of the session. See §2a.

---

## 2. What was done this session

### 2a. BSB Strong's tagging was scrambled, and nothing caught it

`raw/bible/eng-bsb.usfx.xml` — the source BSB word tagging had been built from — is **defective**. Genesis 1:1 tagged "God" as **H8064 (*heavens*)**; H430 (*ʼĕlôhîym*) appeared **nowhere in the file**; "loved" in John 3:16 was untagged.

**Every one of those 630,012 tags resolved to a real lexicon entry.** Foreign-key checks passed. Coverage percentages passed. 100% of verses re-spelled correctly from their token stream. A build could be totally wrong and every structural check would be green.

The fix has two parts:

1. **BSB text and tags now both come from `raw/bsb/full_strongs_usj`** — the Berean interlinear USJ, already on disk for the interlinear build. Taking text and tags from one file is the point: aligning one edition's tags onto another edition's text is exactly how this broke.
2. **`scripts/verify-strongs-coverage.mjs`** (`npm run verify:strongs`) — a hand-verified table of word→number pairings. This is the only check that catches wrong data. Structural hygiene is still reported, but it is not the point.

> **If you touch the tagging pipeline, `npm run verify:strongs` is the test that matters. Add pairings you have personally looked up; never add one you haven't.**

### 2b. KJV is tagged for the first time

The KJV shipped before (eBible's `eng-kjv.osis.xml`) has **zero `<w>` elements** — no word tagging at all. STEPBible, which is the obvious candidate, has **no KJV file**; its only English tagging is TTESV (ESV, copyrighted, excluded here).

KJV now comes from **CrossWire's module** (`eng-kjv-crosswire.osis.xml`, pinned by commit in `fetch-bible-sources.mjs`). Text, tagging **and** red-letter all come from that one file.

Two parsing rules that are easy to get wrong, both in `scripts/lib/osis-words.mjs`:

- **Multi-lemma `<w>` elements.** 18,107 of them. Taking the first `strong:` token is **wrong 87.1% of the time** — it is the Greek article G3588 in 15,758 cases. Genesis 1:1 has `<w lemma="strong:H0853 strong:H01254">created</w>` where H853 is the untranslatable object marker and H1254 (*bara*) is the verb. `assignLemmas` handles the four cases; validated 13/13 against hand-checked verses before it was wired in.
- **Red-letter is a *container* `<q>` here**, not eBible's milestone pair, and one element spans up to 48 verses. Depth must be tracked across verse boundaries.

### 2c. `verse_words` is now annotation, not a second copy of the text

It gained `translation`, `char_start`, `char_end` — half-open ranges into `verses.text`, the same representation `red_letter_spans` uses. Punctuation no longer becomes a tagged token.

`WITHOUT ROWID` on that table saved **18.2 MB**: the implicit primary-key index was storing `(verse_id, position)` a second time, 22.2 MB on its own.

### 2d. Words browse + A–Z rail

The Words screen showed **18 hardcoded starter words and nothing else** — a 14,197-entry lexicon that looked like a list of eighteen. It now has a full alphabetical browse.

- **Ordering is precomputed.** `strongs` carries `sort_key` and `letter`, computed by the build. Sorting in the app meant ~200,000 NFD normalisations on the JS thread before the screen could paint.
- **The fold is load-bearing.** 871 transliterations begin with `ʼ` (aleph) and 639 with `ʻ` (ayin); many more carry circumflexes. A naive first-character bucket files 1,510 entries under `#`. After folding: **0 under `#`**, and only `#`, `F`, `J`, `W` are empty — correct, since Hebrew and Greek transliterations have no F, J or W.
- **The lexicon is warmed at launch** by `BackgroundHousekeeping`, after first paint. There is no loading state.
- **The rail** (`AlphabetRail.tsx`) is a Gaussian fisheye tracking the finger **with no easing** — springs made it lag and grow in visible steps. Only the *list scroll* is rate-limited (90 ms), never the lens. `RailLetter` is memoised because the parent sets state per letter.

### 2e. Storage and startup

- `bible.db` 136 → **119 MB** (see 2c).
- **Transcription scratch is capped at 128 MB.** Capture is 16 kHz mono 16-bit PCM — **1.9 MB/min, 115 MB/hour** — and the policy kept it a full day for crash recovery. Two hours of recording read as a 200 MB "leak". The sweep already honoured `sizeCapBytes`; only the policy line was missing.
- Indexes on every hot path are healthy — no full scans. **The dominant startup cost is database extraction after a version bump**, not query time.

### 2f. Expo Go path

Expo Go **cannot** run this app normally: `whisper.rn` and `@sentry/react-native` are third-party native modules and Expo Go ships a fixed binary carrying only the Expo SDK.

`metro.config.js` swaps both for stubs when `EXPO_GO=1`:

```bash
npm run start:expo-go
```

Resolving at the module level leaves all 26 Sentry call sites untouched. **The override does not install without the env var** — real builds are unaffected. Verified by exporting an iOS bundle: 6.6 MB, no native-module errors.

Trade-offs: no transcription, no crash reporting, and first launch pulls **128 MB of database over the dev server** because Metro serves assets a real build would bundle.

### 2g. Verse interaction

- **Verse selection was invisible in tagged translations.** `TaggedVerseText` has two render paths; the untagged one applied the selection underline and the **tagged one returned early without it**. BSB has word data, so tapping a verse set state and drew nothing. Long-standing; fixed.
- **Note ribbons stopped opening** because `BlockEditor` wrapped `RibbonVerse` in an outer `Pressable` that swallowed every tap. The expand/collapse was never removed — just unreachable. The ribbon now owns both gestures: **tap opens, double-tap (320 ms) arms for Backspace, long-press edits the reference**.
- **`sendVersesToNote.ts`** — one helper, used by both the Bible selection bar and Search rows. Destination is the note you last had open; a new one is created only when there is none.
- **Back button**: `backBehavior="history"` on the tabs, plus a handler in `app/note/[id].tsx` so back closes the open bottom pane before leaving the note. These compose — `BackHandler` tries the most recently added listener first, so an open topic inside the Study pane closes before the pane does.

### 2h. Search ranking

Typing "hea" prefix-matched 3,022 verses ordered by book, so **Genesis 1:1 won every broad query**. Results are now picked by `bm25` relevance and *then* re-sorted into Bible order (the list groups by book, which a bare bm25 order would break). Debounce 160 → 320 ms; queries under 3 characters never hit the database.

Note: `hea` still returns Genesis 1:1 — it contains "hea**vens**". That is a correct match.

---

## 3. Study summaries — built, deliberately not shipped

There is a complete AI summary pipeline: generation (`scripts/generate-study-summaries.mjs`), a staging DB (`data/study-staging.db`), and a review harness (`npm run review`, localhost:8787).

**`study.db` ships 0 summaries. This is intentional — the user decided against the feature.**

Why, and it is worth understanding before anyone revives it: the drafts exhibited **denominational bias**. GRACE OF GOD came back reading Reformed (*"God initiates this work by drawing and calling… continually preserving"*); SALVATION came back synergist (*"Experiencing this deliverance **requires** seeking God"*). **The two contradicted each other** and would have shipped to a multi-denominational audience.

A `NEUTRALITY_RULE` was added to all three prompt stages (`v3-scripture-neutral`) to address this, but **was never tested** — the Gemini free tier is **20 requests per day**, and a topic costs 3–6.

The build gate in `build-study-db.mjs` throws if any unreviewed summary would ship. Leave that alone.

**Cost if revived:** ~35K input + 17K output tokens per topic; ~$1 for all 20 featured topics on Flash. Full coverage of all 4,672 topics is ~$62 — but that is 4,672 summaries needing human review at ~2 min each, which is **156 hours**. The constraint is review, not money.

---

## 4. Design system — non-negotiable

House style is **"Ink & Ribbon"**: whitespace, hairlines and typography do the work.

- **No filled cards, no tinted backgrounds, no bordered containers** for grouping. Separation is whitespace and `StyleSheet.hairlineWidth`.
- **Accent (`#9B2C2C`) is for Scripture only** — verse numbers, references. Never chrome. I violated this with an accent-filled tile on the A–Z rail and it was rightly rejected; the indicator is now a letterform on a paper disc.
- Active state = title in accent + trailing checkmark. Never a fill.
- **No explanatory copy.** Show the thing; don't describe it.
- `fonts.reading` = **Literata** (serif), reserved for actual Scripture. `fonts.ui` = **Hanken Grotesk**. That contrast is the honest fence between Scripture and app text.
- Reanimated worklets only; respect `useReducedMotion`.

**Reanimated gotcha that crashed the app:** calling a JS closure inside `useAnimatedStyle` throws *"Tried to synchronously call a non-worklet function on the UI thread"*. It took down the whole Search tab because the rail renders there. Worklets can capture plain values, not functions.

---

## 5. Commands

```bash
npm run fetch:bible-sources   # download + verify raw sources
npm run build:bible           # regenerate bible.db (verifies before shipping)
npm run verify:strongs        # tagging spot-checks — the test that matters
npm run build:study           # regenerate study.db (needs bible.db)
npm run review                # summary review harness, localhost:8787
npm run start:expo-go         # Expo Go with native modules stubbed
npx tsc --noEmit              # must be 0
npx jest                      # 372 tests
npm run check:contrast        # colour contrast gate
```

Release APK from `android/`: `./gradlew assembleRelease` → `android/app/build/outputs/apk/release/app-release.apk`. **Check the printed Gradle exit code, not the wrapper's.**

Install (adb is not on PATH):

```bash
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "C:\Users\thepa\dev\church-notes\android\app\build\outputs\apk\release\app-release.apk"
```

**Two Windows gotchas.** `build:bible` cannot run while anything holds `bible.db` open — the review server and any `generate-study-summaries` process both do. And `packageRelease` fails intermittently on a locked APK; delete `android/app/build/outputs/apk/release/app-release.apk` and rebuild.

---

## 6. Data at a glance

```
verses          155,486    KJV, WEB, WEBBE, BSB, ASV
verse_words   1,463,172    BSB 718,660 + KJV 744,512, both fully tagged
strongs          14,197    full lexicon, sort_key + letter precomputed
topics            5,319    4,672 with ≥1 verse reference (Nave's)
topic roots       5,826    across 1,348 topics
summaries             0    deliberately
```

`interlinear.db` (89 MB) is an **optional download**, not bundled. It is the largest removable item on a device.

Topics and Words are different things and are often confused: **Topics** is Nave's subject index (editorial, includes verses that never use the word — 2 Samuel 22:31 is under FAITH but says "trust"). **Words** is the Strong's lexicon (mechanical, every occurrence of one original-language word). Searching an English word in Words *does* bridge to the Greek/Hebrew roots — that works today and is easy to assume is broken.

---

## 7. Parallel work — important

**Cursor has been editing this repo at the same time.** Commit `6f8df6e` ("Make scripture references inline nodes…") is Cursor's, not from the session this document describes, and touches `BlockEditor.tsx` heavily (+424 lines), plus recorder and reference-preview work.

Several uncommitted files are also Cursor's: `src/database/app/userTopics.ts`, `src/features/study/userTopicAdapter.ts`, `src/utils/displayCase.ts`, `.claude/launch.json`, `public/` — a user-topics feature in progress.

**Check `git log` and `git status` before assuming any uncommitted change is yours.** Cursor also once left a type error that broke the build (`onScrollToIndexFailed` is a FlashList v1 prop; you are on v2.0.2).

---

## 8. Open items

- **~25 uncommitted files**, mixed authorship. Reconcile before doing anything large.
- **`colorAccent` fix is ephemeral** — lives only in gitignored `android/`, dies at next prebuild (§1b). Needs a config plugin.
- **`expo-doctor` reports 12 packages out of date** against SDK 57. Tolerable for local Android builds; a common cause of first-failure on a cloud iOS build.
- **iOS has never been built.** `eas.json`'s development profile is `"simulator": true` (needs a Mac). A physical iPhone needs `simulator: false` **and an Apple Developer membership** — there is no free path.
- **Rotate the Sentry auth token.** Outstanding across several sessions. The DSN is public by design and fine committed; the auth token is not.
- **Signing keys differ across machines.** A device carrying a build from another keystore cannot be updated, only wiped. Standardise on one key.
- **Red-letter is invisible in tagged translations.** Same early-return in `TaggedVerseText` that hid verse selection — 1,848 BSB verses. Selection was fixed; red-letter was not. Now that char offsets exist, the fix is to compose spans over `verses.text` rather than rendering a token stream.
- **Topic roots are thin for the largest topics.** GOD and JESUS, THE CHRIST ship none: their identifying words (YHWH, Elohim, Jesus, Christ) are proper nouns and get filtered, while ordinary theological vocabulary is too common to clear the concentration threshold. Showing one arbitrary root was worse, so topics with fewer than 2 ship none.

---

## 9. How to work on this

Two habits mattered more than anything else here:

**Measure before diagnosing.** I twice asserted a cause confidently and was wrong — once blaming `push(...spread)` for a crash (V8 handles 14,220 args fine; the real cause was the worklet rule), once declaring English→Strong's search broken when 30 of 30 test words already resolved. Both took one script to disprove. The database is right there; query it.

**Verify on the device, not in the database.** "The data is correct in `bible.db`" and "the user can see it" are different claims. Red-letter shipped invisible for months on exactly that gap, and verse selection was broken the same way.

Comments in this codebase are long on purpose. Each one usually records a bug that was expensive to find. Match that where a decision is non-obvious; don't narrate ordinary code.
