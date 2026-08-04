# Church Notes — Study Mode & Seamless Capture

> **Addendum to** the Church Notes build spec. Turns the app from capture-only into a study tool: word study (English + original/root), a study "basket," a composer that places findings into notes without leaving the study surface, and a reworked co-resizing split-view.
> **For:** dev agent (Expo SDK 57, TypeScript). Follow `.cursorrules` (FlashList, tokens, async SQLite, safe-area, accent-is-Scripture-only, Reanimated on the UI thread).

---

## How it composes (read this first)
The flow is one motion, not three features:

**Study in the bottom pane → tap verses into the basket → open the composer → shape & confirm → verses land in the note above.**

- **Study mode** produces results.
- **Basket** gathers results across searches (persists until inserted or cleared).
- **Composer** shapes them (destination, order, commentary, grain) and inserts.
- **Split-view** frames it so the note is visible above while studying below — insert happens with no screen change.

---

## ⚠️ Decision to make before building root study
Root word study queries `verse_words` (word → `strongs_number`). **Confirm where that tagging lives:**
- **If in the always-bundled `bible.db`** → root study works offline for everyone. Proceed.
- **If in `interlinear.db` (now download-on-demand)** → root study requires the 89MB download. Then either:
  - **(a)** Move the Strong's word-level tagging into `bible.db` so root study is always available (recommended — it's a core study feature, not a power-user extra), **or**
  - **(b)** Gate Study's "root" mode behind the interlinear download with a clear prompt ("Original-word study needs the interlinear pack — download 89MB?").

Pick (a) if you can; root study is the headline feature and shouldn't sit behind a big download. This choice is a prerequisite for Part A §2.

---

# PART A — Study mode

Add a third mode to the search surface: **Notes · Bible · Study.**

## A0. Prerequisite audit
- Count distinct verses with a `strongs_number` in `verse_words` vs. total verses, per testament. This tells you how complete root study will be. Surface honest coverage in the UI; never promise "every occurrence" if tagging is partial.

## A1. English word study (surface)
Reuses verse FTS; the work is presentation, not new data.
```sql
-- verses containing the English word, current translation
SELECT v.id, v.book_id, v.chapter, v.verse, v.text
FROM verses_fts f JOIN verses v ON v.id = f.rowid
WHERE f.text MATCH ? AND v.translation = ?
ORDER BY v.book_id, v.chapter, v.verse;
```
- Emphasize the matched term in each row (weight, not color — accent stays Scripture-structural).
- Group results by Testament → Book. Show a total count.

## A2. Root / original word study (deep — the differentiator)
Every verse tagged with a specific Strong's number, regardless of English rendering.
```sql
SELECT v.id, v.book_id, v.chapter, v.verse, v.text
FROM verse_words vw JOIN verses v ON v.id = vw.verse_id
WHERE vw.strongs_number = ? AND v.translation = ?
GROUP BY v.id
ORDER BY v.book_id, v.chapter, v.verse;
```
- Header card (reuse `LexiconSheet` content): original lemma (e.g. ἀγάπη), transliteration (agapē), Strong's number (G26), short gloss, occurrence count.
- **One Strong's number per study.** Do not merge "similar" words — that would re-flatten the meaning the tool exists to reveal. Show connections (A3), don't blend them.

## A3. The English→Strong's bridge (the signature moment)
When the user searches an English word, show which original words it translates, so they *discover* the distinction.
```sql
-- for verses matching the English word, group the underlying original words
SELECT vw.strongs_number, s.lemma, s.transliteration,
       COUNT(DISTINCT vw.verse_id) AS n
FROM verse_words vw
JOIN strongs s ON s.number = vw.strongs_number
WHERE vw.verse_id IN (/* verse ids from the A1 FTS match */)
  AND lower(vw.word) IN (/* the query + its inflections */)
GROUP BY vw.strongs_number
ORDER BY n DESC;
```
- Render as a row above the results: *"love" translates:* **ἀγάπη agapē (G26) · 116** · **φιλέω phileō (G5368) · 25** · … Tapping one switches to the A2 root study for that number.
- Inflection handling: match a small stem set (love/loved/loves/loving/lovest) or a simple stemmer. Note the approximation; it's a discovery aid, not a proof.

## A4. Input & entry points
- Study search field accepts: an **English word** → A1 + A3; a **transliteration** ("agape") resolved via `strongs.transliteration` → A2; a **Strong's number** (`/^[GH]\d+$/`, e.g. `G26`) → A2 directly.
- From the Bible reader: tap a word → extend the existing `openWordStudy` from "define" to **"Study this word"** → opens A2 for that word's Strong's number.
- Results list uses **FlashList** with `getItemType` (header card vs. verse row vs. group header).

## A5. Topical study (sequenced, not now)
Topical ≠ word study — it needs to know "anxious" and "fret not" are one theme, which text matching can't do. Ship in this order:
1. **Bundled public-domain topic index** (e.g. Nave's Topical Bible, PD): topic → verse list. Deterministic, offline, free. Do this first when you tackle topical.
2. **User tags** — a "verses tagged #grace" view; zero new data, reuses existing tags.
3. **Semantic/AI topical** — Phase-5 optional-cloud only.
Leave A5 out of the first Study release; build A1–A4 first.

---

# PART B — Seamless capture

## B1. Active-note tracking (foundation)
- `noteUiStore` holds `currentNoteId`, set when a note opens, cleared only on explicit "close." Everything below defaults its destination to this note.

## B2. Study basket
- A Zustand `basketStore`: an ordered list of items `{ ref: {bookId,chapter,verse}, source?: { strongsNumber, lemma, count } }`.
- **Persists** until inserted or explicitly cleared — survives leaving the study screen, switching tabs, reading a verse. It's a collection, not a fragile selection.
- Each result row has a select toggle (checkmark); selected rows join the basket.
- A persistent **basket bar** (bottom, above the pane) shows the count and **"Add N to note"**. Includes a **Clear** affordance.

## B3. Composer (bottom sheet)
Opens from the basket bar. This is where gathering becomes placement.
- **Destination:** defaults to the active note (`currentNoteId`). Options: keep active · **pick another note** (your note list in select mode) · **New note…** (B4).
- **Items:** the basket list, **reorderable** (drag). Remove individual items here.
- **Commentary (optional):** a text field whose content becomes a paragraph/quote block placed above the verses.
- **Grain toggle:** *Verses only* (each → a ribbon-verse block) vs. *Verse + finding* (also inserts a small note of the word-study result, e.g. "ἀγάπη agapē G26 · 116×").
- **Insert:** appends blocks to the destination note via the **existing** `note_references` / ribbon-verse insertion path (do not invent a new insert path). Close sheet → toast **"Added N to *[note]*"** with **Undo**. Clear the basket on success.

## B4. New note from basket
- In the composer's destination picker, **New note…** reveals a title field (+ optional folder/template).
- On insert: create the note, insert the blocks, set it as `currentNoteId`, show the same toast. This removes the dead-end where a user deep in word study has no note to capture into.

## B5. Undo
- The toast's **Undo** removes the just-inserted blocks (and deletes the note if it was created by B4). Keep it simple: one-level undo of the last insert.

---

# PART C — Split-view rework (fix the co-resize bug)

## C1. The bug
Currently one pane overlays the other instead of both resizing — the panes aren't sharing measured space (likely an absolute-positioned or fixed-height child). Fix so both panes always move together from a single ratio.

## C2. Correct model
- One flex container; measure its height once via `onLayout` (`H`), account for the divider height (`D`).
- A single **Reanimated shared value `ratio`** (0–1) is the source of truth.
- `topHeight = ratio * (H - D)`, `bottomHeight = (1 - ratio) * (H - D)`. Both panes read the **same** `ratio` via `useAnimatedStyle`, so any change resizes both simultaneously.
- The divider uses a `PanGesture` (react-native-gesture-handler) whose worklet updates `ratio` **on the UI thread** (smooth drag, per `.cursorrules`), clamped to `[minRatio, maxRatio]` so neither pane collapses below a usable minimum (~120pt).
- Persist `ratio` **per pane mode** in `noteUiStore` on gesture end.
- **Never** absolutely-position or hard-code a pane height. No overlay.

## C3. Add Study as a pane mode
- Extend the icon-pill mode switcher: **None · Audio · Bible · Study.**
- Study-in-pane is what makes B seamless: the note sits on top, study runs below, composer inserts into the note above with no navigation.

## C4. Keyboard & platform
- When the composer/keyboard opens, panes must not jump — offset by keyboard height, keep the note's insertion point visible.
- Test resize on a **physical Android** and an iPhone; the overlay bug is suspected on both. Confirm both panes track the divider on each.

---

# Roadmap & acceptance

### Prereqs
- [ ] A0 Strong's-coverage audit + the interlinear/`bible.db` tagging decision (a or b).

### Study mode
- [ ] A1 English word study (FTS, grouped, term emphasized)
- [ ] A2 root study by Strong's number (header card from lexicon data)
- [ ] A3 English→Strong's bridge row
- [ ] A4 input resolver (English / transliteration / Strong's #) + tap-to-study from reader; FlashList results
- **Accept:** Search "love" → grouped verses + a bridge row showing agapē/phileō with counts; tap agapē → every G26 verse; tapping a word in the reader opens its root study.

### Capture
- [ ] B1 active-note tracking in `noteUiStore`
- [ ] B2 persistent study basket + select toggles + basket bar
- [ ] B3 composer sheet (destination, reorder, commentary, grain) → insert via existing ribbon-verse path
- [ ] B4 new-note-from-basket
- [ ] B5 one-level undo
- **Accept:** Select 5 verses across two word studies → basket persists across a tab switch → composer → add commentary → insert into the active note as ribbon blocks → toast + working Undo. New-note path creates, inserts, and sets current note.

### Split-view
- [ ] C2 single-ratio co-resizing panes (Reanimated + gesture-handler), clamped, persisted per mode
- [ ] C3 Study added to the pane mode switcher
- [ ] C4 keyboard offset + cross-platform verification
- **Accept:** Dragging the divider resizes **both** panes together (no overlay), neither collapses past the min, ratio persists per mode, verified on physical Android + iPhone.

### Suggested order
A0 → C2/C3 (fix the frame first) → A1–A4 → B1 → B2 → B3 → B4 → B5 → C4. Topical (A5) is a later pass.

---

## Notes for the dev
- Reuse, don't reinvent: adding a verse is what the ribbon-verse + `note_references` system already does when a user types a reference — B just triggers it from a new place. The note picker is your folder/note list in select mode. The split machinery is `NoteBottomSplit`; C2 fixes its sizing math, it doesn't replace it.
- Keep `accent` Scripture-only throughout Study and the basket/composer chrome.
- All queries use the async SQLite API with the indexes from the performance checklist; add an index on `verse_words(strongs_number)` if not present — root study leans on it.
