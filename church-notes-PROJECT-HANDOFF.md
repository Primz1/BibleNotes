# Church Notes — Full Project Handoff & Context Document

**Purpose:** Complete context transfer for a new Claude account. Read this top-to-bottom to be fully oriented, then use the *Deliverables* index and *Open Items* to continue building. This is the authoritative source of truth for the project as of the handoff.

**How to work with Jeremy (read first):** casual, direct, concise. He wants *ready-to-use deliverables* (`.md` spec files he hands to build agents), not long prose or code dumps in chat. He often dictates via voice, so expect transcription noise — read for intent, play it back to confirm when ambiguous. He values honest pushback over agreeableness: if an approach is a detour or a risk, say so. He runs build agents in Cursor; these specs are written *for those agents*, with explicit acceptance tests and do-not lists so the agent can't take a shortcut that corrupts data or breaks the design.

---

## 1. What the app is

**Church Notes** — an offline-first mobile app for **sermon capture + Bible study**. Two jobs: (1) take structured notes during sermons (with on-device audio transcription), and (2) study Scripture (reader, word study, topical study). Everything works with no network and no account; the phone is the source of truth.

**What makes it different:** notes are **structured typed blocks**, not plain text. Scripture references are **first-class data** (book/chapter/verse/translation), parsed deterministically from what you type or speak, and rendered live as inline "ribbon verses." It's a reading-and-study tool with a strong, restrained visual identity — not a generic notes app.

**Audience:** churchgoers, pastors, people doing serious personal study — including older users, so accessibility/dynamic-type matters.

## 2. Tech stack & environment

- **Expo SDK 57, React Native 0.86, React 19, TypeScript (strict).**
- **Dev-client app** (NOT Expo Go) — native modules are in play.
- **whisper.rn** — on-device speech-to-text (the Whisper model runs locally).
- **SQLite** — local databases (see §4).
- **FlashList** — all long lists virtualized.
- Native package `com.churchnotes.app`, scheme `churchnotes`, v1.0.0.
- **Repo:** currently at `C:\Users\thepa\OneDrive\Desktop\BibleNotes\church-notes`. **KNOWN HAZARD: it's on OneDrive**, which causes stale CMake path failures. Strong standing recommendation to move it off OneDrive (e.g. `C:\dev\church-notes`). Still pending.
- **Toolchain:** Cursor + build agents, 21st.dev MCP, Claude Design, GitHub as shared source of truth.
- **Launch plan:** Android-first. iOS compile-check via free EAS simulator build; $99 Apple Developer account deferred.
- **Error reporting:** `@sentry/react-native` + Expo config plugin, `enabled: !__DEV__`, `sendDefaultPii:false`, `tracesSampleRate:0.2`, `beforeSend` scrubs note content + audio.

## 3. Design system — "Ink & Ribbon"

Reading-first, typography-led. The single most important aesthetic rule governs everything.

**Fonts:**
- **Literata** (serif) — verse text and note body. *Serif = Scripture/reading.*
- **Hanken Grotesk** (sans) — all UI chrome, labels, headings. *Sans = the app talking.*
- **IBM Plex Mono** — verse numbers, Strong's numbers, counts (tabular).

**Accent = deep ribbon-red, SCRIPTURE-ONLY.** `#9B2C2C` (light) / `#D65A52` (dark). Never on chrome, buttons, tabs, selection fills, or non-Scripture UI. If accent is doing anything other than marking Scripture, it's a bug.

**Light tokens:** bg `#F9F7F3` · surface `#FFFFFF` · surface-sunken `#F2EFE9` · ink `#1A1613` · ink-muted `#6B6259` · line `#E7E2D9` · accent `#9B2C2C` · accent-tint `#F4E6E4`
**Dark tokens:** bg `#14110F` · surface `#1C1815` · surface-sunken `#100D0B` · ink `#ECE6DC` · ink-muted `#9A9084` · line `#2E2823` · accent `#D65A52` · accent-tint `#2A1917`

**Radius:** button 12, chip 10, card 14, pill full.

**THE CORE STRUCTURAL RULE:** structure comes from **whitespace + one flat surface + hairline rules** — **never nested filled containers.** No cards inside cards, no sunken boxes behind rows as structure. **Selection = checkmark / accent text / underline / left-rule, NEVER a filled background.**

**Signature element:** an inline verse that "unfurls" with a **2px accent left-rule** — the ribbon. Used when a reference expands to show its verse.

**Other conventions:** skeletons over spinners; determinate progress for anything >2s; safe-area top (content starts `insets.top + 12`); touch targets ≥44pt iOS / 48dp Android; red-letter (words of Christ) needs its *own* `redletter` token (`#C0392B`/`#E06B5E`), distinct from `accent`, or selection and Christ's-words become indistinguishable.

**Recurring failure mode to guard against:** build agents default to wrapping everything in filled boxes — the exact opposite of Ink & Ribbon. A whole *design-correction* pass was needed once because an agent did this. Review heuristic: *if a diff introduces `accent-tint`/`surface-sunken` as a selection fill, it's wrong.*

## 4. Data architecture (SQLite)

Three databases:

**`app.db`** — writable, the user's data. Schema at v4 (v1 core, v2 attachments, v3 indexes, v4 `notes.speaker`). Tables: `folders`, `notes`, `tags`, `note_tags`, `note_references`, `note_links`, `attachments`.

**`bible.db`** — bundled, read-only, ~87MB. Tables: `books`, `verses`, `verses_fts` (full-text search), `strongs` (the Strong's lexicon — translation-independent), `verse_words` (per-word Strong's tagging), `cross_references`. **BSB carries the Strong's word tagging** (see §5.7). KJV tagging is being added alongside.

**`study.db`** — bundled (10–15MB), read-only. The topical study layer (Nave's). Being built now (see §5.5). Bundled, NOT downloaded — unlike interlinear.

**`interlinear.db`** — ~89MB, **download-on-demand** (opt-in, wifi-warned). The heavy original-language word-by-word layer. Deferred/optional; basic Strong's word study works without it because the tagging lives in `bible.db`.

**Notes on data philosophy:**
- Scripture reference extraction is **deterministic parsing, NOT LLM**. LLM enrichment is always opt-in, never a dependency.
- Sync is fenced as "local only for now" — Settings ships this text ("no account to create"), which also shrinks the legal surface.
- Notes are stored as typed **blocks** (block document format), not plain text.

## 5. Feature areas & workstreams

### 5.1 Note editor (block-based)
Structured typed blocks. Scripture refs render inline as ribbon verses. **Enter-key model** (after a lag/complexity fix): *Enter splits the current line at the caret; the new line inherits the same type; EXCEPTION — an empty formatted line converts in place to a paragraph.* Performance mandate: O(1) local array splice, stable ids + React.memo rows, synchronous local state + debounced (300–500ms) SQLite persist, read caret from native selection. Explicit DO-NOTs: no re-parsing the whole doc on Enter, no synchronous scripture parse on Enter, no per-keystroke SQLite writes. Open question: should Enter at end of a heading create another heading (current) or drop to paragraph (toggle)?

### 5.2 Transcription / recording → notes
On-device whisper.rn. Cloud (whisper-1, NOT gpt-4o-transcribe) is an optional upgrade. **Recording→notes revamp:** removed per-line checkboxes entirely; transcript inserts as **editable paragraph blocks** (whisper segments/sentence breaks, not one blob) in a single transaction; ribbon verses inline at mention points; one-level undo; "add & keep audio" via `attachments`. **Reference tuning:** spoken-form normalization (number words, ordinals, ranges), fuzzy book matching + homophone map (Filipinos→Philippians, revelations→Revelation), contextual book carry-over, gated `verses_fts` quotation recovery, **confidence tiers** (High→auto ribbon verse, Medium→confirmable chip, Low→discard), common-word book disambiguation (Job/Mark/Acts/Numbers require a nearby chapter:verse or "book of" cue). Open questions: default destination (new note vs. append); refs inline vs. grouped; medium-confidence chip UX.

### 5.3 Bible reader
Reader with translation toggle, brightness, search, prev/next, verse-action bar (Study/Refs/Share), chapter picker. **Five features specced:** (1) **red-letter** words of Jesus — built as a DATA task at DB-build time via a `red_letter` range table, fast-path plain verses stay single text nodes; (2) **verse selector** mirroring the chapter selector; (3) book picker **remembers last position**; (4) exiting interlinear **restores the pre-interlinear translation**; (5) **tappable/multi-select verses** (YouVersion-style) feeding the *existing* study basket. Guardrails: memoized verse rows (a tap re-renders one row), FlashList everywhere, debounced prefs. Open questions: which of the 5 translations can source words-of-Christ data; whether selection clears on leaving a chapter.

### 5.4 Translations
Five: **KJV** (reading default), **BSB** (Strong's-tagged substrate), **WEB**, **WEBBE**, **ASV**. Licensing: KJV/ASV/WEB/WEBBE public domain; **BSB requires specific attribution.** KJV is public domain except **UK Crown copyright** (already accepted since KJV already ships).

### 5.5 Topical Study Compiler (Nave's) — ACTIVE BUILD
Turning the Study section into a real topical study layer from **Nave's Topical Bible**.
- **Source (decided):** Brady Stephenson `bible-data` CSV (`NavesTopicalDictionary.csv`), **CC BY 4.0** → one Credits line. Nave's itself (1897) is public domain. Avoid the CCEL PDF (non-commercial restricted).
- **Validated against the real DB:** 5,319 topics, 3-column CSV (`section,subject,entry`), all A–Z (no X). ~58k references. **30.7% carry-over** (17,790 refs inherit their book from the previous ref — the crux risk: a naive mapper *misattributes*, e.g. files Genesis under a Chronicles topic). Book abbreviations resolve to **~100%** of the KJV canon after a small variant map (EZK→Ezekiel, 1JN/2JN/3JN→John, JAS/JOL/NAM, and JUD=Jude-vs-Judges disambiguation).
- **The carry-over normalizer is the same logic already solved in `scanTranscript.ts`** for sermons — port it, don't reinvent. Rule: **book inherits, chapter is always explicit.**
- `study.db` is **bundled** (10–15MB), not downloaded.
- Build spec: `church-notes-study-compiler-naves-build.md` (full schema, parser grammar, acceptance tests).
- **The cross-reference track (344,800 pairs, 100.00% resolving, CC-BY) was explicitly DROPPED/deprioritized** in favor of topical study — Jeremy's call. It's a licence-clean, objective corpus that repairs the "Refs" button, but it's not the product he's building. Available to revisit later; not active.

### 5.6 Study Enrichment (context + AI summaries) — SPECCED
Turns a topic from a *list of verses* into an *actual study*. Two tiers:
- **Tier 1 — Context (deterministic, no AI, ships freely):** on expanding a reference, pull surrounding verses (the passage window) from `bible.db` at runtime; a small curated 66-row `book_meta` table (author/setting/genre/theme); speaker from existing red-letter data.
- **Tier 2 — Summaries (AI at BUILD TIME only, reviewed before shipping):** short per-topic synthesis, **grounded strictly in that topic's own verses** (fed only those verse texts, must cite supporting refs), theological guardrails (descriptive not authoritative, never adjudicates contested doctrine — flag `contested`, humble tone pointing back to Scripture, no invented facts). **Provenance mandatory** (`origin='ai_summary'`, model, prompt_version, confidence, review_status). **Hard gate: only `approved`/`edited` summaries compile into `study.db`.**
- **Review is a BUILD-TIME step — NO app account, NO auth, NO admin screen.** Reviewer is Jeremy, locally. A **`scripts/review-summaries.mjs` localhost harness** (`npm run review`) shows each summary beside its source verses with keyboard approve/edit/reject, writing to a *staging* store; a compile step promotes only approved rows into the bundled DB. The shipped app has zero review capability. `reviewed_by` is a plain audit string, not a login.
- **Scope reality:** reviewing all 5,319 by hand is ~40 hrs. Summaries are **optional per topic** — review high-traffic topics first (Fear, Love, Prayer, Faith, Grace, Forgiveness, Salvation, Marriage + PoC set), ship those; long tail stays context-only until reviewed. App renders cleanly with or without a summary.
- **Visual fence:** summaries render in **Hanken** (not Literata), no accent, no card, permanent "Study note · AI-generated, reviewed" label. Serif=Scripture, sans=app.
- Build spec: `church-notes-study-enrichment-build.md`.

### 5.7 Word study / Strong's tagging — KJV ADD IN PROGRESS
- **BSB** currently carries the Strong's tagging, bundled in `bible.db` (`strongs` lexicon + `verse_words` per-word tags). `studyQueries.ts` hardcodes `STUDY_TRANSLATION='BSB'`. **KJV has zero tagged words today**, so word study is currently a BSB-only feature.
- **Decision: keep BSB, ADD KJV** so word study works when reading KJV too.
- **Key fact:** the `strongs` lexicon is translation-independent (shared) — KJV adds only a second set of `verse_words` tags, not a second dictionary.
- **Source:** STEPBible-Data (CC BY 4.0) preferred; verify the exact KJV-tagged file + coverage against real verse IDs first (fallbacks: OpenScriptures, getbible v2, CrossWire, Zefania). Note CrossWire's KJV had ~108 missing Greek numbers — coverage test must catch that class.
- **Schema work:** add `translation_id` to `verse_words` (backfill existing rows to `'BSB'`), ingest KJV as `'KJV'`, backfill `strongs` to full BSB∪KJV coverage. Handle KJV italicized/supplied words (no Strong's → no tag). De-hardcode `studyQueries.ts` so **word study follows the reading translation.**
- Build spec: `church-notes-kjv-word-tagging-build.md`.

### 5.8 Topical Study screens (UI) — DESIGNED
Three surfaces, Ink & Ribbon, accent allowed *only* on Scripture:
- **Index:** A–Z browse of 5,319 topics, live search, alphabet fast-scroll rail, virtualized, count per topic in mono. No cards, no chevrons.
- **Topic detail (the payoff):** references grouped under Nave's facet headings (compact citations); tap a citation to **unfurl the verse inline** (2px accent left-rule, Literata body, mono accent number); multiple can open at once; per-verse quiet actions (Open in reader / Add to note [reuse existing basket] / Copy); whole-chapter refs never inline-expand (→ "open in reader"); testament filter as underline tabs (uses denormalized `testament`); "See also" topic links; **permanent honesty footer** "Topical groupings from Nave's Topical Bible."
- **Entry point — mount-agnostic:** designed so topical study can be its own tab OR fold into the existing Search → Study mode, switchable later by a prop (`hasOwnHeader` + injected query), not a rewrite.
- Design spec: `church-notes-topical-study-screens-design.md`.

### 5.9 Memory & cache cleanup — SPECCED
Two workstreams, one safety rule: **only free/delete things regenerable offline.**
- **Memory:** whisper model loads on demand + unloads after idle (biggest RAM consumer); capped image cache; verify list recycling; release off-screen Bible chapters; tear down audio players; bounded LRU for in-memory caches; respond to OS memory-pressure.
- **Cache:** a single `cacheManifest.ts` owns all temp paths; age + size eviction per category (whisper scratch, thumbnails, export temp, abandoned downloads, logs, Sentry spool); runs after first paint on launch / on background / on pressure / manual.
- **Hard denylist:** the three DBs + `-wal`/`-shm`, completed `interlinear.db`, any audio referenced by an `attachments` row, committed note content. An audio file is only clearable if no `attachments` row points to it AND no job is using it.
- **Storage settings screen** (designed, see below): shows Recordings (real, not clearable) / Study & Bible data (fixed) / Cache (clearable) + total; one "Clear cache" button; NO delete-recordings action.
- Build spec: `church-notes-memory-cache-cleanup.md`.

### 5.10 Storage screen (UI) — DESIGNED
Ink & Ribbon, **no accent at all** (no Scripture on this screen). The breakdown is a **monochrome "measure line"** — a hairline bar where segments differ by ink *weight* not colour, so cache reads as the faintest/removable part. Outlined (not filled) "Clear cache" button, reassurance caption ("Your notes, recordings, and Bible data are never touched"), five states (calculating→skeleton, populated, clearing→determinate, done→"Freed X MB", nothing-to-clear→disabled). No chevrons, no filled cards.
- Design spec: `church-notes-storage-screen-design.md`.

## 6. Cumulative decision log

- Transcription: on-device whisper.rn core; cloud (whisper-1) optional.
- Scripture extraction = deterministic parsing, never LLM. LLM enrichment opt-in only.
- Interlinear = download-on-demand (~89MB); Strong's word-tagging stays bundled in `bible.db` so basic word study is offline for everyone.
- Sync = local only for now (no accounts) — shrinks legal surface.
- Android-first; iOS simulator compile-check; Apple Developer account deferred.
- Enter-key: split at caret, inherit type; empty formatted line → convert to paragraph.
- Verse multi-select feeds the EXISTING study basket — no second pipeline.
- Red-letter needs its own `redletter` token, distinct from `accent`.
- Recording→notes: no per-line checkboxes; full transcript as editable paragraph blocks in one transaction.
- `study.db` bundled (10–15MB), not downloaded.
- **Nave's source = Brady Stephenson CSV, CC-BY, one credit line.**
- **Cross-reference track dropped in favor of topical study.**
- **Study enrichment = context (deterministic) + AI summaries reviewed before shipping via local no-account harness.**
- **KJV word tagging added alongside BSB (shared lexicon); word study follows reading translation.**
- **Storage screen breakdown = monochrome measure line, no accent.**

## 7. Deliverables index (all `.md` specs produced)

*Current session (topical study + housekeeping):*
- `church-notes-study-category-taxonomy.md` — master taxonomy of all high-value study categories, 15 families, each tagged by origin ([A] automatic / [R] rule-based / [S] semantic / [C] curated); PoC-10.
- `church-notes-study-compiler-naves-build.md` — Nave's ingest build spec (schema, parser grammar with carry-over rule, book-abbrev map, acceptance tests). **Primary active build.**
- `church-notes-study-enrichment-build.md` — context + reviewed AI summaries, provenance schema, local review harness.
- `church-notes-kjv-word-tagging-build.md` — add KJV Strong's tagging alongside BSB.
- `church-notes-topical-study-screens-design.md` — Index / Topic detail / Entry-point UI.
- `church-notes-memory-cache-cleanup.md` — memory + cache cleanup engine.
- `church-notes-storage-screen-design.md` — Storage settings screen UI.

*Earlier (foundation + launch prep):*
- `church-notes-app-spec.md` — core build spec: all SQLite schemas, block format, scripture parser, 5-phase roadmap.
- `church-notes-ui-design-prompt.md` — 16-screen UI design prompt.
- `church-notes-crossplatform-ui-patch.md` — iOS+Android fixes (safe areas, touch targets, elevation).
- `church-notes-design-updates.md` — translation switcher, theme toggle, safe-area.
- `church-notes-safe-area-fix.md` — measured top-zone rule.
- `church-notes-transcription-addendum.md` — whisper pipeline, attachments schema, spoken-form parseReference.
- `church-notes-editor-enter-key-fix.md` — Enter-key model + performance fix.
- `church-notes-loading-states-design-prompt.md` — 11 loading states, light+dark.
- `church-notes-bible-reader-features.md` — the 5 reader features.
- `church-notes-recording-to-notes-revamp.md` — recording revamp + reference tuning.
- `church-notes-design-correction.md` — design-regression fixes + "keep, do not touch" list.
- `church-notes-study-and-capture-spec.md`, `church-notes-performance-checklist.md`, `church-notes-launch-prep-cursor-tasks-v2.md`, `.cursorrules`, `.gitignore`.

*(Also produced: demo-video script + AI-video prompt pack + logo generation prompt — marketing assets, lower priority for the build.)*

## 8. Current status

App runs on Android with: Notes tab (folder chips, FAB, offline empty-state), Bible reader (translation toggle, chapter picker, verse-action bar), Search (Notes/Bible/Study modes), full Settings (Appearance, 5 translations, Interlinear download, Sync local-only, AI enrichment Off/On-device/Cloud, Whisper model Tiny/Base/Small, About with legal links: Privacy Policy / Terms / Credits & Attribution / OSS Licenses).

**Active build front:** the Nave's topical study layer (ingest → `study.db` → Index/Detail screens), with enrichment and KJV tagging queued behind it.

## 9. Open items / what's next

**Build queue (this workstream):**
- Implement the Nave's ingest per `church-notes-study-compiler-naves-build.md` (carry-over normalizer is the crux).
- Then KJV word tagging (Phase 1 = verify source coverage first).
- Then study enrichment (context first, then reviewed summaries — build the review harness).
- Build the topical study Index/Detail/Entry screens.
- Decide topical entry point: own tab vs. inside Study search mode (designed to defer).
- Implement memory/cache cleanup + Storage screen.

**Standing engineering debts:**
- **Verify Sentry end-to-end in a PREVIEW build** (0 events ever; `enabled:!__DEV__` suppresses dev-client — temporarily force `enabled:true`, throw a test exception, confirm, revert). Top priority.
- Commit the uncommitted unwrap-on-backspace edit (blockFormat.ts / BlockEditor.tsx).
- **Move repo off OneDrive** (stale CMake failures).
- Expo/EAS login, `eas build:configure`, Android preview build, free iOS simulator compile-check.
- Tags UX gap: Speaker replaced Tags in the note header; tags still searchable but unwritable — decide add-path or retire.
- whisper.rn Metro exports-subpath warning — verify production bundling.
- Accessibility / dynamic type (older audience); scripture-parser test suite.

**Design/product decisions pending:**
- Heading Enter behavior; scrollbar approach (hold-to-scrub vs native); verse underline style; red-letter data coverage per translation; recording destination default; refs inline vs grouped; medium-confidence chip UX; Refs UI volume handling (if cross-refs ever revived, John 3:16 could return hundreds).

**Legal/compliance (mapped, docs not yet drafted):**
- Privacy Policy, T&C/EULA (with recording-consent clause shifting liability to user), store data-safety disclosures, mic/recording consent (`NSMicrophoneUsageDescription`, two-party-consent states CA/PA/FL), COPPA "not directed to under 13," BSB attribution, OSS notices. Key insight: every heavy obligation attaches to optional cloud features or accounts — staying local-only shrinks the footprint. Attribution lines now also needed for: **Nave's (CC-BY)** and **STEPBible KJV tagging (CC-BY)**.

**Branding (undecided):** app name, tagline, and an icon-scale simplified logo variant (the detailed open-book render won't survive app-icon scale).

## 10. Recurring principles (the spec-writing DNA)

Every build spec for this project follows these, and new ones should too:
1. **Deterministic over AI.** Parse, don't infer, wherever possible. AI is build-time-only, opt-in, provenance-tagged, never a runtime dependency.
2. **Never present interpretation as Scripture or fact.** Provenance on everything; visual fencing (Hanken vs Literata); honesty footers/labels.
3. **Never silently drop or misattribute data.** Log it to a report; carry-over must not misfile.
4. **Empirical verification before committing a data source** — pull it, test resolution against the real DB, report coverage + gaps + license. (This method found the 30.7% Nave's carry-over and the 100% cross-ref resolution.)
5. **Ink & Ribbon discipline** — flat, typographic, hairline rules, accent = Scripture only, no filled containers as structure, no filled selection states.
6. **Offline-first is sacred** — never move core data to download-only; never delete anything not regenerable offline.
7. **Specs written for agents** — explicit schema, explicit acceptance tests the agent runs on itself, explicit do-not lists, reuse-existing-logic pointers (e.g. `scanTranscript.ts` carry-over).
8. **Reuse existing pipelines** — the study basket, the composer destination picker, the scanTranscript carry-over logic. Don't build second pipelines.

---

*End of handoff. The most load-bearing files to re-read when resuming: `church-notes-app-spec.md` (architecture/schemas), `church-notes-study-compiler-naves-build.md` (active build), and this document (context + decisions + open items).*
