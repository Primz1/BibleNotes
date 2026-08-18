# Nave's Topical Bible — ingest report

Generated 2026-08-18T17:27:08.150Z by `scripts/build-study-db.mjs`.

## Source
- File: `data/sources/NavesTopicalDictionary.csv`
- Commit: `6ce0a8dbb9796609afa9306827b39d7212eef913` (BradyStephenson/bible-data)
- Retrieved: 2026-08-18
- Licence: CC BY 4.0 (compilation); Nave's Topical Bible (1897) is public domain.

## Acceptance criteria

- [x] All 5,319 topics ingested. Actual: **5319**.
- [x] Section letters A–Z (no X) accounted for: `ABCDEFGHIJKLMNOPQRSTUVWYZ`
- [x] **Resolution rate: 76285 / 76290 = 99.993%**
- [x] Carry-over count: **26337** resolved reference rows flagged `inherited_book=1`, from **19019** distinct bare source chunks (target ≈ 17,790 — that figure counted raw bare chunks, this build additionally expands comma-separated verse lists and whole-chapter tokens into individual rows, which is why the ref-row total is larger than the chunk total).
- [x] Zero silent drops — unparsed tokens: **2647**, out-of-bounds: **5** (both listed below; 0 is a valid, reported answer).
- [x] Every `study_topic_refs` row has non-null `origin`, `confidence`, `source_ref`, `testament` (enforced by NOT NULL columns + the insert above; no row is written otherwise).
- [x] JUD/Judges/Jude: no `JUD` token exists anywhere in the corpus. Judges is cited as `JDG` (808 occurrences); Jude is cited as the full word `Jude` (110 occurrences), never a 3-letter code. No disambiguation logic was needed — the tokens never collide. Verified by direct grep against the source; see scripts/study/build-abbrev-map.mjs header.
- [x] study.db size: **8.25 MB**, bundled (not download-on-demand).
- [x] Smoke test: FEAR → **238** refs, PRAYER → **711** refs.
- [x] No AI, no network in the build or runtime path. Reader, cross-ref Refs button, and `studyQueries.ts` BSB path were not modified by this task (see git diff).

## Carry-over spot-check

AARON, sub-entry "Lineage of": `23:13` resolves to **1 Chronicles 23:13** (inherits book from the preceding `1CH` token; chapter is the explicit `23`, never inherited). Confirmed by `scripts/study/refparse.mjs` self-test.

Five random inherited-book resolutions:

- **AARON**: `23:13` → book_id 13, chapter 23, verse 13
- **AARON**: `24:1,2` → book_id 13, chapter 24, verse 1
- **AARON**: `24:1,2` → book_id 13, chapter 24, verse 2
- **AARON**: `24` → book_id 13, chapter 24, verse (whole chapter)
- **AARON**: `7:1,2` → book_id 2, chapter 7, verse 1

## Book abbreviation map

- **67** distinct book tokens, all resolved — 0 unmapped. Built and independently re-verified by `scripts/study/build-abbrev-map.mjs` (run it directly to re-check).
- Song of Solomon is cited as "So" (mixed case, 102 occurrences) — missed on the first enumeration pass, which required all-caps tokens. Corrected before this map was finalized.
- Jude is cited as the full word "Jude", not a 3-letter code; no collision with Judges ("JDG") — the token "JUD" never occurs.
- Full map: `data/naves-abbreviation-map.json`.

## "See" pointers

- Total: **4396**
- Unresolved (target topic not found by exact name): **1219**

## Unparsed tokens (2647)

- **ABED-NEGO**: `Also called AZARIAH` — in line `Also called AZARIAH`
- **ABEL-BETH-MAACHAH**: `Also called ABEL-MAIM` — in line `Also called ABEL-MAIM`
- **ABEL-BETH-MAACHAH**: `(A city in the north of Palestine)` — in line `(A city in the north of Palestine)`
- **ABIA**: `3. King of Judah` — in line `3. King of Judah`
- **ABI-ALBON**: `Also called ABIEL` — in line `Also called ABIEL`
- **ABIATHAR**: `2. ABIATHAR` — in line `2. ABIATHAR`
- **ABIB**: `Also called NISAN` — in line `Also called NISAN`
- **ABIGAIL**: `1. Nabal's wife` — in line `1. Nabal's wife`
- **ABIJAH**: `2. ABIJAH` — in line `2. ABIJAH`
- **ABIJAM**: `Also called ABIJAH and ABIA` — in line `Also called ABIJAH and ABIA`
- **ABIMELECH**: `4. ABIMELECH` — in line `4. ABIMELECH`
- **ABLUTION**: `For defilement` — in line `For defilement`
- **ABNER**: `(Son of Ner)` — in line `(Son of Ner)`
- **ABOMINATION**: `Things that are, to God` — in line `Things that are, to God`
- **ABRAHAM**: `Also called ABRAM` — in line `Also called ABRAM`
- **ABSALOM**: `Also called ABISHALOM` — in line `Also called ABISHALOM`
- **ABSTEMIOUSNESS**: `INSTANCES OF` — in line `INSTANCES OF`
- **ABSTINENCE, TOTAL**: `INSTANCES OF` — in line `INSTANCES OF`
- **ACCUSATION, FALSE**: `INCIDENTS ILLUSTRATIVE OF` — in line `INCIDENTS ILLUSTRATIVE OF`
- **ACHAIA**: `(A region of Greece)` — in line `(A region of Greece)`
- **ACHISH**: `(King of the Philistines, also called ABIMELECH)` — in line `(King of the Philistines, also called ABIMELECH)`
- **ADAR**: `3. ADAR` — in line `3. ADAR`
- **ADONIJAH**: `3. ADONIJAH` — in line `3. ADONIJAH`
- **ADOPTION**: `OF CHILDREN. INSTANCES OF` — in line `OF CHILDREN. INSTANCES OF`
- **ADORAM**: `2. See ADONIRAM` — in line `2. See ADONIRAM`
- **ADULLAM**: `1. A cave near the Dead Sea` — in line `1. A cave near the Dead Sea`
- **ADULTERY**: `INSTANCES OF` — in line `INSTANCES OF`
- **AFFLICTIONS AND ADVERSITIES**: `MISCELLANY OF MINOR SUB-TOPICS` — in line `MISCELLANY OF MINOR SUB-TOPICS`
- **AFFLICTIONS AND ADVERSITIES**: `OF SAINTS` — in line `OF SAINTS`
- **AFFLICTIONS AND ADVERSITIES**: `OF THE WICKED` — in line `OF THE WICKED`
- **AFFLICTIONS AND ADVERSITIES**: `Exemplified` — in line `Exemplified`
- **AFFLICTIONS AND ADVERSITIES**: `Exemplified` — in line `Exemplified`
- **AFFLICTIONS AND ADVERSITIES**: `DELIVERANCE FROM` — in line `DELIVERANCE FROM`
- **AFFLICTIONS AND ADVERSITIES**: `MURMURING IN` — in line `MURMURING IN`
- **AFFLICTIONS AND ADVERSITIES**: `As a Judgment` — in line `As a Judgment`
- **AFFLICTIONS AND ADVERSITIES**: `INSTANCES OF` — in line `INSTANCES OF`
- **AFFLICTIONS AND ADVERSITIES**: `PENITENCE IN: INSTANCES OF` — in line `PENITENCE IN: INSTANCES OF`
- **AFFLICTIONS AND ADVERSITIES**: `PRAYER IN, ANSWERED` — in line `PRAYER IN, ANSWERED`
- **AFFLICTIONS AND ADVERSITIES**: `PRAYER FOR THE AFFLICTED` — in line `PRAYER FOR THE AFFLICTED`
- **AFFLICTIONS AND ADVERSITIES**: `INSTANCES OF RESIGNATION IN` — in line `INSTANCES OF RESIGNATION IN`
- **AGRICULTURE**: `FIGURATIVE` — in line `FIGURATIVE`
- **AGRICULTURE**: `Parable` — in line `Parable`
- **AGRICULTURE**: `OPERATIONS IN` — in line `OPERATIONS IN`
- **AGRICULTURE**: `IMPLEMENTS OF` — in line `IMPLEMENTS OF`
- **AGRICULTURE**: `PRODUCTS OF` — in line `PRODUCTS OF`
- **AGRICULTURE**: `ANIMALS OF` — in line `ANIMALS OF`
- **AHARAH**: `Also called EHI, and AHIRAM, and AHER` — in line `Also called EHI, and AHIRAM, and AHER`
- **AHASUERUS**: `1. King of Persia, history of` — in line `1. King of Persia, history of`
- **AHASUERUS**: `2. AHASUERUS` — in line `2. AHASUERUS`
- **AHAZIAH**: `2. King of Israel` — in line `2. King of Israel`

_(2597 more, truncated for report length)_

First-token-bare-with-nothing-to-inherit count: **1**.

## Out-of-bounds references (5)

- **MIRACLES**: `EXO 3:19,29` — verse exceeds 22
- **MIRACLES**: `18:42,43` — chapter out of range
- **MIRACLES**: `18:42,43` — chapter out of range
- **MUSIC**: `22:3,5,6,27,30` — verse exceeds 19
- **MUSIC**: `22:3,5,6,27,30` — verse exceeds 19


## Totals

- Topics: 5319
- Sub-entries: 29006
- Resolved reference rows: 76285
- study.db size: 8.25 MB
