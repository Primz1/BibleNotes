# Handover — Church Notes, Study Enrichment

**For:** the next agent (Cursor) picking up `church-notes-study-enrichment.md` (Context + Reviewed Summaries).
**Written:** 2026-08-18, at the end of a session that shipped the Nave's topical browser and made it fast.
**Read this before touching anything.** Several things in this repo look wrong until you know why they're that way, and two of them have already caused shipped bugs.

---

## 0. State of the tree — read first

Working branch: `integrate/up-to-date-apk`. **Nothing from this session is committed.** 13 modified files, 2 new. `git status` before you start; if it's clean, someone committed after this was written and the section below is stale.

```
 M app/(tabs)/_layout.tsx          M src/database/study/queries.ts
 M app/_layout.tsx                 M src/database/study/schema.ts
 M app/settings.tsx                M src/features/bible/BibleReader.tsx
 M scripts/build-study-db.mjs      M src/features/settings/store.ts
 M study-ingest-report.md          M src/features/study/StudyPanel.tsx
 M src/features/transcription/whisper.ts        M src/features/study/TopicBrowser.tsx
 M src/features/transcription/whisper.native.ts
?? src/features/study/topicCache.ts
?? src/features/study/__tests__/topicCache.test.ts
```

Verified green as of handover: `npx tsc --noEmit` → 0 errors. `npx jest` → **21 suites, 245 tests, all passing**. Release APK builds (`GRADLE_EXIT:0`) and installs.

**Unrelated but outstanding:** the `SENTRY_AUTH_TOKEN` was pasted into a chat in plaintext earlier in this project and **still needs rotating**. It belongs only in EAS secrets — never in `eas.json`, never echoed into a command. (The Sentry **DSN** is public by design and is fine committed.)

---

## 1. The single most important thing: `.db` files are not in git

```
.gitignore:46 → assets/**/*.db
```

`assets/bible/bible.db` (~87 MB) and `assets/bible/study.db` (8.35 MB) are **build artifacts**. They are not tracked, not in LFS, and will not arrive with a clone. You regenerate them:

```bash
npm run build:study
```

`build:study` was missing from `package.json` and I added it this session — `build:bible` was already there. `build-study-db.mjs` reads `data/sources/NavesTopicalDictionary.csv` **and `assets/bible/bible.db`** (it validates every reference against real verse bounds), so bible.db must exist first.

Corollary that matters for your spec: **`study.db` is regenerated from scratch on every build.** Anything you add to it — `book_meta`, `study_topic_summaries` — must be produced by the build script or copied in by a compile step that runs as part of it. Hand-editing the shipped `study.db` will be silently destroyed by the next `npm run build:study`. Your staging store must live **outside** `assets/` for exactly this reason.

---

## 2. Two traps that already shipped bugs. Do not re-learn these.

### 2a. A changed `.db` does not reach a device that already has one

`SQLiteProvider`'s `assetSource` and `importDatabaseFromAssetAsync` copy from assets **only when the target file does not already exist** (`forceOverwrite` defaults false, and enabling it would re-copy 87 MB every launch). So the extracted filename carries the version:

- `src/database/bible/version.ts` → `BIBLE_DB_VERSION = 2`, `BIBLE_DB_FILENAME = 'bible-v2.db'`
- `src/database/study/schema.ts` → `STUDY_DB_VERSION = 2`, `STUDY_DB_FILENAME = 'study-v2.db'`

**When you add `book_meta` or `study_topic_summaries`, bump `STUDY_DB_VERSION` to 3.** If you forget, the APK will contain your new tables while every existing device keeps reading the old extracted copy, and the feature will appear to do nothing.

This is not hypothetical. Red-letter text shipped completely invisible this way: the data was verified correct at the source, the delivery path was never checked. **Verifying data in the `.db` is not the same as verifying it on screen.** Check it on a device.

`deleteSupersededBibleDbs()` in `version.ts` reclaims the old copies. There is no study equivalent yet — worth adding when you bump to v3, since v1 and v2 files will linger at ~8 MB each.

### 2b. Never write into the SQLite directory with `expo-file-system`

Copying `study.db` with `File.copySync` fails at runtime with **"Permission is required for this action."** Cause: expo-sqlite reports its directory as `context.filesDir.canonicalPath + "/SQLite"`, and `canonicalPath` resolves Android's `/data/user/0/<pkg>` symlink to `/data/data/<pkg>`, while expo-file-system's permission service scopes writes by string-prefixing the **unresolved** path. The two never match; every write is denied.

Use `SQLite.importDatabaseFromAssetAsync`, which does the copy natively and never crosses the JS permission layer. `src/database/study/schema.ts` documents this at length. Don't "simplify" it back.

---

## 3. What exists right now

### 3a. `study.db` v2 — the schema you're extending

```
study_topics        (5,319)  id, section, name, slug, source, ref_count
study_topic_entries (29,006) id, topic_id, ordinal, label, source_ref
study_topic_refs    (76,285) id, topic_id, entry_id, book_id, chapter, verse_start,
                             verse_end, is_whole_chapter, inherited_book, testament,
                             origin, confidence, source_ref
study_topic_links    (4,396) id, topic_id, target_name, target_topic_id
indexes: idx_topics_slug, idx_topics_name (partial, WHERE ref_count > 0),
         idx_refs_topic, idx_refs_book_ch
```

Ingest quality: **76,285 of 76,290 references resolved (99.993%)**, 5 out-of-bounds. 4,672 topics have ≥1 reference; the rest are cross-reference stubs. `study-ingest-report.md` has the full breakdown.

`ref_count` is denormalized and **added this session** — the browse list filters and orders by it on every keystroke, and computing it as a `LEFT JOIN … COUNT` over 76k rows was slow enough to see. It's written once after ingest and never mutated at runtime.

### 3b. `bible.db` v2 — what you'll read verse text and context from

```
verses          (155,486) id, translation, book_id, chapter, verse, text
books                (66) id, name, abbreviation, testament, chapter_count
red_letter_spans  (8,032) translation, book_id, chapter, verse, spans, source, mode
strongs          (14,197) number, lemma, transliteration, definition, language
verse_words     (811,289) verse_id, position, word, strongs_number
verses_fts      (155,486) FTS5 over text
cross_references     (52) — small; unrelated to Nave's
```

Translations: **KJV, WEB, BSB, ASV** (+ interlinear as a separate ~90 MB optional download). The topical layer is KJV-only by design — Nave's is a KJV-era index.

Relevant to your spec's §1c: **speaker tagging exists only as red-letter spans** (words of Christ), in `red_letter_spans.spans` as `"a-b,c-d"` character offsets — `undefined` = none, `null` = whole verse. There is **no general speaker inference** ("Words of Moses") and the spec says don't build one. Reuse red-letter or omit.

### 3c. Application layer

| File | What it is |
|---|---|
| `src/database/study/schema.ts` | Opens `study.db`, **attaches `bible.db` as schema `bible`**, probes it. |
| `src/database/study/queries.ts` | `searchTopics`, `listTopics`, `getTopicsByName`, `getTopicRefs`. |
| `src/features/study/topicCache.ts` | Read-through LRU + prefetch. Featured topics pinned. |
| `src/features/study/TopicBrowser.tsx` | Browse/search + topic detail. **Your rendering work lands here.** |
| `src/features/study/StudyPanel.tsx` | Word study (Strong's/BSB). Separate feature — leave alone. |
| `src/features/study/basketStore.ts` | Verse basket → note insertion. Shared by both. |

---

## 4. The performance work — understand it before you extend it

This is the part most likely to be accidentally undone, because the fast version looks stranger than the slow one.

**`getTopicRefs` used to fetch verse text one reference at a time** — a separate awaited query per verse. GOD has 3,633 references, so opening it meant 3,633 sequential round trips, each a JS→native bridge crossing.

I tried batching into OR-grouped chunks and **benchmarked it against the real database. It was slower** (700ms vs 576ms for GOD). Discarded. What worked was attaching `bible.db` to the study connection and making the whole read one indexed join:

| Topic | refs | per-ref loop | attached join |
|---|---|---|---|
| GOD | 3,633 | 576 ms | **13 ms** |
| JESUS, THE CHRIST | 1,960 | 172 ms | **6 ms** |
| PRAYER | 711 | 92 ms | **4 ms** |
| FAITH | 766 | 74 ms | **3 ms** |

In-process numbers; on device the gap is wider because the loop was also paying bridge overhead 3,633 times. Verse-hit counts match the old path exactly — nothing was dropped.

So: **`study.db` and `bible.db` are one connection at runtime.** Your summary and `book_meta` queries can join across both freely, using the `bible.` prefix (exported as `BIBLE_SCHEMA`).

**The attach uses a plain filesystem path, deliberately not a `file:…?mode=ro` URI.** URI filenames are only honoured when `SQLITE_USE_URI` is compiled in; where it isn't, SQLite takes the whole string as a literal filename, finds nothing, and **silently attaches a brand new empty database** — every verse would come back null with no error raised. Same silent-failure shape as the red-letter bug. There's a `COUNT(*)` probe right after the attach that turns that into a loud error. Don't remove it.

**Caching** (`topicCache.ts`): 20 curated topics warmed at startup and **pinned** so scrolling can't evict them; unpinned LRU capped at 24; in-flight deduplication; typing prefetches the top 5 matches; scrolling prefetches visible rows but only after a 350 ms settle. `peekTopic` returns `undefined` for "never loaded" vs `null` for "known not to exist" — that distinction stops the UI re-querying a topic that will never resolve. 8 tests cover all of it, because every failure mode here is silent.

---

## 5. Design system — non-negotiable, and your spec depends on it

The house style is **"Ink & Ribbon"**: whitespace, hairlines, and typography do the work. There was a regression earlier where everything got boxed, and it was explicitly reverted. So:

- **No filled cards, no tinted backgrounds, no bordered containers** for grouping. Separation is whitespace and `StyleSheet.hairlineWidth` rules.
- **Accent colour is for Scripture only** — verse numbers, references. Never for chrome or UI affordances.
- Active/selected state = title in `accent` + a trailing checkmark. Never a fill, tint, or border box.
- **No explanatory copy.** The user asked for this twice and I stripped it app-wide this session: settings `Note` blocks, the Nave's intro paragraph, the word-study coverage card. Show the thing; don't describe it. The word-study empty state is now a tappable list of 18 common words instead of a paragraph about what word study is.

**The font contrast is load-bearing for your spec** (`src/theme/tokens.ts`):

- `fonts.reading` = **Literata** (serif) — reserved for actual Scripture.
- `fonts.ui` = **Hanken Grotesk** (sans) — the app talking.

Your spec's §Rendering requires summaries in Hanken, never Literata. That's not arbitrary styling — **serif vs sans is the honest fence between Scripture and synthesis.** Getting it wrong makes AI text look like the Bible. Also required: the permanent "Study note · AI-generated, reviewed" label, no accent, no filled card, visually subordinate to the verses beneath.

Red-letter tokens if you need them: `redletter: '#BE3620'` light, `'#F2907F'` dark. That light value was retuned from `#C0392B` to clear 4.5:1 contrast over the selection wash — `npm run check:contrast` enforces it.

---

## 6. Notes on the enrichment spec specifically

Read `church-notes-study-enrichment.md` (saved into the repo root this session — it existed only in chat before) as authoritative; these are just the places it meets this codebase. Note the base spec it extends, `church-notes-study-compiler-naves-build.md`, is **not** in the repo — it was also chat-only. Its outcome is what `scripts/build-study-db.mjs` and `study-ingest-report.md` describe, so treat those as the record of it.

**§1a passage window** — the spec says compute at runtime from `bible.db`, don't bake into `study.db`. That's now trivial: the databases are already attached to one connection. `getPassageWindow(book, chapter, verse)` is a single query with `verse BETWEEN ? AND ?`, clamped by `books.chapter_count` / max verse. Put it in `src/database/study/queries.ts` alongside the rest.

**§1b `book_meta`** — 66 rows, `book_id` matching `bible.db`'s `books.id`. Note `books` already carries `testament` and `chapter_count`; don't duplicate what's there, and don't let the two disagree.

**§2d/§2e staging store** — must live outside `assets/` (see §1: that directory is regenerated). Suggest `data/study-staging.db`, gitignored or committed as you prefer, but *not* under `assets/`. The compile step that promotes `approved`/`edited` rows into `study.db` should run **inside or immediately after `build-study-db.mjs`**, since that script drops and recreates everything.

**§2e-bis, no runtime review** — worth stressing because it's easy to drift: the app has no accounts, no auth, no server, no sync. It is entirely offline-first, local-only. Adding a review UI would be the first authenticated surface in the whole product. Don't. `reviewed_by` is a plain audit string.

**Acceptance criterion "nothing unreviewed ships"** — make this a hard assertion in the build script that throws, not a report line. `build-study-db.mjs` already ends with read-back smoke tests against the finished file; add it there, in the same style.

**Scope** — the spec is right that 5,319 topics can't be reviewed at once. `FEATURED_TOPICS` in `topicCache.ts` is already a curated, verified list of 20 high-traffic topics (all 20 resolve; 6,948 refs total). It overlaps heavily with the spec's suggested first batch and is a reasonable starting set. If you extend it, verify the names resolve — Nave's names are stored exactly as printed (`'JESUS, THE CHRIST'`, `'GRACE OF GOD'`), and `getTopicRefs` matches on exact name.

**Memory** — warming 20 topics currently holds ~7,000 ref objects with verse text (~2–3 MB). Adding summaries to that payload is fine; adding context windows to it would not be — keep the window at runtime as the spec says.

---

## 7. Conventions worth matching

- **TypeScript strict**, Expo SDK 57, RN 0.86, React 19, New Architecture, Expo Router (file-based).
- **Reanimated worklets only** — this project does not use JS `Animated`. Respect `useReducedMotion`.
- **Zustand 5** stores per feature; selectors returning primitives for per-row re-render isolation.
- **FlashList 2.x** for long lists — `getItemType` per row kind, stable `keyExtractor`.
- **Comments explain *why*, not *what*.** The existing comments in `schema.ts`, `queries.ts` and `topicCache.ts` are long on purpose: they each record a bug that was expensive to find. Match that where a decision is non-obvious; don't narrate ordinary code.
- Tests live in `__tests__/` beside the feature. Jest mock factories can't close over non-`mock`-prefixed variables — name shared mocks `mockFoo`.

## 8. Commands

```bash
npm run build:study        # regenerate assets/bible/study.db from the Nave's CSV
npm run build:bible        # regenerate assets/bible/bible.db (needs fetched sources)
npx tsc --noEmit           # typecheck — must be 0 before you hand anything back
npx jest                   # 245 tests
npm run check:contrast     # colour contrast gate
```

Release APK (from `android/`): `./gradlew assembleRelease` → `android/app/build/outputs/apk/release/app-release.apk`. **Always check the printed Gradle exit code, not the wrapper's** — they differ, and a failed build can exit 0.

Install (adb is not on PATH; this is Windows PowerShell, note the leading `&`):

```bash
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "C:\Users\thepa\dev\church-notes\android\app\build\outputs\apk\release\app-release.apk"
```

---

## 9. Known-open, not part of the enrichment spec

- **Rotate the Sentry auth token.** Still outstanding.
- **Nothing is committed.** See §0.
- No `deleteSupersededStudyDbs()` — old `study-v1.db` / `study-v2.db` will accumulate at ~8 MB each once you bump to v3.
- The 5 unresolved Nave's references (out of 76,290) are logged in `study-ingest-report.md` and were accepted as out-of-bounds in the source text.
