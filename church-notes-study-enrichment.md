# Church Notes — Study Enrichment: Context + Reviewed Summaries (Build Spec Addendum)

Extends: `church-notes-study-compiler-naves-build.md`. That spec builds the topic → verse index. This one turns each topic from a list of verses into an actual study: the surrounding context of each verse, plus a short summary of what the passages say together.

Decision locked: Context (deterministic) + AI summaries reviewed before shipping. No summary reaches a user unread. Same execution rules as the base spec: deterministic where possible; AI at build time only, never runtime; provenance on everything; never present interpretation as Scripture or doctrine.

## The two tiers (and why they're separate)

**Tier 1 — Context.** Deterministic, no AI, ships immediately. Turns a bare reference into a readable passage.

**Tier 2 — Summary.** AI-generated at build time, grounded strictly in the topic's own verses, gated behind human review. Fenced off from Scripture visually and in the data model.

They are separate tables and separate pipeline stages. Tier 1 can ship without Tier 2. A topic with no approved summary still shows context + verses and looks complete.

## Tier 1 — Context (deterministic)

Everything here is fetched from data you already own. No model.

### 1a. Passage window (runtime, not stored)

For any cited verse `(book, chapter, verse)`, "surrounding context" = the verses around it in the same chapter. Compute at runtime from `bible.db` — do not bake into `study.db` (keeps it small):

* On expanding/peeking a reference, query verses `[verse-2 .. verse+2]` clamped to chapter bounds.
* The cited verse is the focus; neighbors render dimmer (see rendering). This is "what was going on" — the immediate passage — for free.

### 1b. Book metadata (small curated table, 66 rows)

A one-time table giving each verse its setting. Build it, then review it through the same gate as summaries (it's light interpretation).

```sql
CREATE TABLE book_meta (
  book_id    INTEGER PRIMARY KEY,   -- matches bible.db
  author     TEXT,                  -- traditional attribution
  testament  TEXT NOT NULL,         -- 'OT' | 'NT'
  genre      TEXT,                  -- Law, History, Wisdom, Prophecy, Gospel, Epistle, Apocalyptic
  setting    TEXT,                  -- one line: when/where/to whom
  theme      TEXT,                  -- one-line book theme
  origin     TEXT NOT NULL DEFAULT 'curated',
  review_status TEXT NOT NULL DEFAULT 'pending'
);
```

66 rows. AI may draft it; a human approves it before it ships. Traditional authorship stated as traditional (don't adjudicate authorship debates).

### 1c. Speaker (reuse existing)

If speaker tagging exists from the red-letter work, surface it in context ("Spoken by Jesus", "Words of Moses"). Do not build new speaker inference here — reuse or omit.

## Tier 2 — Summaries (AI at build time, reviewed before shipping)

### 2a. Unit of summary

Default: one summary per topic (bounds the review load). For very large topics, per-facet summaries are allowed but not required in v1. A summary is optional — most topics will ship with none until reviewed, and that's fine.

### 2b. Grounding — the anti-hallucination core

The model is fed only the actual verse texts of that topic (pulled from `bible.db`) and summarizes only from those. It has no license to import outside theology.

* Input to the model = topic name + Nave's facet labels + the full KJV text of every verse in the topic.
* The model must ground every statement in those verses and cite the supporting references.
* Output is structured JSON (below), not prose-in-the-wind, so review can check each claim against its cited verse.
* Explicit instruction: "Summarize only what these verses say. Do not add doctrine, history, or cross-references not present here. If the passages don't support a general claim, don't make it."

### 2c. Theological guardrails (this is a serious-study Bible app)

Bake these into the generation prompt and enforce them in review:

* **Descriptive, not authoritative.** "These passages describe…", not "You must…". The app synthesizes; it does not preach or issue verdicts.
* **No adjudicating contested doctrine.** On matters that divide traditions (election/free will, baptism, eschatology, church governance, etc.), present what the text says and flag the topic `contested=1` rather than ruling. Reviewers give contested topics extra scrutiny; some may ship context-only.
* **Never contradict or "correct" the text.** No modern reinterpretation, no speculation about what the author "really meant."
* **Humble tone that points back to Scripture.** The summary is a doorway to the verses, not a replacement. It should make the reader want to read the passages, not skip them.
* **No invented facts, names, dates, or references.** If it isn't in the provided verses or `book_meta`, it doesn't go in.

### 2d. Provenance schema

```sql
CREATE TABLE study_topic_summaries (
  id            INTEGER PRIMARY KEY,
  topic_id      INTEGER NOT NULL REFERENCES study_topics(id),
  facet_id      INTEGER REFERENCES study_topic_entries(id),  -- NULL = topic-level
  summary       TEXT NOT NULL,
  supporting_refs TEXT NOT NULL,     -- JSON: the verse refs the summary leans on
  origin        TEXT NOT NULL DEFAULT 'ai_summary',
  model         TEXT NOT NULL,       -- model id used
  prompt_version TEXT NOT NULL,      -- for audit / regeneration
  confidence    REAL NOT NULL,       -- model self-rated, informational only
  contested     INTEGER NOT NULL DEFAULT 0,
  review_status TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | edited | rejected
  reviewed_by   TEXT,
  reviewed_at   TEXT,
  edited_summary TEXT                -- reviewer's edited text, if edited; this is what ships
);
```

**Shipping rule (hard):** only rows with `review_status IN ('approved','edited')` are compiled into the bundled `study.db`. `pending` and `rejected` never ship. The generator writes to a staging store; the compile step filters on review status. An unreviewed summary in the shipped DB is a build failure.

### 2e. The review gate (concrete workflow)

The generator does not write straight to `study.db`. It writes a review manifest a human works through:

1. Generator produces `study-summary-review.md` (or a simple local review view) — one entry per topic containing: the topic name, the generated summary, and the full text of every source verse inline beside it, so the reviewer checks the summary against the actual Scripture without leaving the page.
2. Reviewer marks each: approve / edit (supply corrected text) / reject, and confirms the `contested` flag.
3. A compile step reads the decisions and writes only approved/edited summaries into `study.db`.
4. `prompt_version` + `model` are recorded so any batch can be regenerated and re-reviewed later.

**Scope reality** (state it, don't hide it): ~5,319 topics is far too many to review at once. Recommended order: generate + review the high-traffic topics first (Fear, Love, Prayer, Faith, Grace, Forgiveness, Salvation, Marriage, and the PoC set), ship those, leave the long tail summary-less (context + verses only) until later review passes. The app must render gracefully with or without a summary per topic.

### 2e-bis. Review is a build-time step — NO app account, NO auth, NO admin screen

This is critical and must not be misbuilt: the review workflow lives entirely in the build pipeline on the author's machine. It is not a feature inside the shipped app.

* There is no admin account, no login, no server, no runtime review UI. The shipped app has zero review capability — it only ever reads finished, approved summaries baked into the read-only `study.db`, exactly like it reads `bible.db`.
* The reviewer is the author (Jeremy), working locally on the repo. `reviewed_by` is a plain text field (e.g. initials) for the audit trail — not an authenticated identity. Do not build any auth around it.
* Review happens against the staging store (a local `study-staging.db` or JSON), never against the bundled DB. The compile step is the only thing that promotes approved rows into `study.db`.
* By install time, every summary is already reviewed and frozen. Users never see, and can never reach, an unreviewed summary or a review control.

### 2e-ter. Local review harness (build this — `npm run review`)

Give the author a fast local way to click through summaries. Two acceptable forms; build Form A unless the batch is tiny.

**Form A — localhost review harness (preferred).** A small script (`scripts/review-summaries.mjs`) that:

* Serves a plain localhost page (no framework needed; a single static page + a tiny local API is fine). Localhost only — no exposed port, no cloud, nothing to log into.
* Shows one topic at a time: the generated summary on top, and the full text of every source verse it was grounded on beside it, so the author checks the summary against the actual Scripture without leaving the page. Also shows the `contested` flag and the model's cited `supporting_refs`.
* Controls, keyboard-driven for speed: Approve (a/✓), Edit (opens the text inline; saved text goes to `edited_summary` and status → `edited`), Reject (r/✗), Skip/next. Show progress ("47 / 320 reviewed").
* Writes each decision straight back to the staging store (`review_status`, `edited_summary`, `reviewed_by`, `reviewed_at`). Resumable — reopening picks up where the author left off; already-decided topics are filtered out unless "review all" is toggled.
* Applies Ink & Ribbon lightly (it's an internal tool, so polish is optional) but must render source verses in Literata and the summary in Hanken, so the author reviews it the way the user will see it.

**Form B — review file (fallback for a first tiny batch).** The generator writes `study-summary-review.md` into the repo: each topic = the summary followed by its source verses inline, with a `status:` line (`pending` → author edits to `approved`/`edited`/`rejected`) and an editable summary block. The author works it in Cursor; the compile step parses the statuses. No tool to build; fine for ~20–50 topics, tedious beyond that.

Either form feeds the same compile step, which promotes only `approved`/`edited` rows into `study.db`. The harness is authoring infrastructure; it ships nothing.

### 2f. Language / performance

Corpus is tiny (~5,319 topics, ~58k refs) — host language is irrelevant to speed. Use Node/TS to match `build-bible-db.mjs` unless there's a reason not to. The only real cost is the build-time model calls; batch them, cache by `(topic_id, prompt_version)` so re-runs don't re-bill unchanged topics.

## Rendering (how enrichment appears — Ink & Ribbon)

Extends the topical-study screen design. Two additions to Topic detail:

* **Context peek:** expanding a reference shows the focus verse (Literata `ink`, number mono `accent`, 2px accent left-rule as specced) with its neighbor verses dimmer (`ink-muted`, Literata, no accent — they're context, not the cited verse). A quiet "Open in reader" jumps to the full passage. Book setting (from `book_meta`) can show as a one-line caption when useful.
* **Summary block — fenced from Scripture:** where an approved summary exists, it appears near the top of the topic as a Study note. Fence it typographically so it can never be mistaken for the Word:
  * Body in Hanken Grotesk (the UI font), not Literata — Literata stays reserved for actual Scripture. Sans body = "the app is talking," serif = "this is the Bible." That contrast is the honest fence.
  * No accent, no ribbon-red, no filled card. A hairline rule and a small label do the framing.
  * A permanent small label: "Study note · AI-generated, reviewed" in `ink-muted`. Never hide the provenance.
  * Placed above the verse groups as an intro, or per-facet if facet-level — always visually subordinate to the Scripture beneath it.

## Deliverables

1. `book_meta` builder + the 66-row table (drafted, then reviewed).
2. Context query in the study data layer: `getPassageWindow(book, chapter, verse)` → focus + neighbors from `bible.db`.
3. `scripts/generate-study-summaries.mjs` — build-time generator: pulls each topic's verses from `bible.db`, calls the model with the grounded/guarded prompt, writes structured results to the staging store + the review manifest. Caches by `(topic_id, prompt_version)`.
4. `scripts/review-summaries.mjs` — the local, no-account review harness (Form A: localhost page, one topic at a time, summary beside source verses, keyboard approve/edit/reject, resumable). Writes decisions to the staging store. Fallback Form B (`study-summary-review.md`) acceptable only for a tiny first batch.
5. Compile step: reads the staging store, writes only `approved`/`edited` summaries into bundled `study.db`. This is the only path from staging → shipped DB.
6. Rendering: context peek + fenced Study-note block.
7. Credits: note that summaries are AI-generated and human-reviewed (transparency).

## Acceptance criteria — agent runs these, pastes results

* [ ] **Nothing unreviewed ships:** prove `study.db` contains zero summaries with `review_status` outside `approved`/`edited`. A `pending` or `rejected` row in the shipped DB fails the build.
* [ ] **Grounding holds:** for a sample of 10 generated summaries, every factual claim traces to one of the topic's actual verses. Show the summary + its cited verses. No claim sourced from outside the provided text.
* [ ] **Context is deterministic:** `getPassageWindow` returns the correct neighbor verses, clamped at chapter bounds, with no model call and no network.
* [ ] `book_meta` has 66 reviewed rows; authorship stated as traditional; no debate adjudicated.
* [ ] **Contested flag works:** at least one genuinely contested topic is flagged and handled per policy (extra review or context-only).
* [ ] **Fencing verified:** summaries render in Hanken (not Literata), carry the "AI-generated, reviewed" label, use no accent and no filled card. A user cannot mistake a summary for Scripture.
* [ ] **Graceful without summary:** a topic with no approved summary renders cleanly (context + verses only), no empty block, no error.
* [ ] **Build-time only:** confirm no model/network call exists in any runtime path — generation is entirely offline-built, shipped as data.
* [ ] **No account, no runtime review:** confirm the shipped app contains no review UI, no admin screen, no auth, and no write path to summaries. Review exists only in `scripts/review-summaries.mjs` against the local staging store; the harness is not bundled into the app. `reviewed_by` is a plain string, not an authenticated identity.
* [ ] **Caching:** re-running the generator with an unchanged `prompt_version` re-bills zero unchanged topics.

## Do-NOT list

* Do not call a model at runtime — summaries are pre-generated, reviewed data, shipped in `study.db`.
* Do not ship any summary that isn't `approved`/`edited`.
* Do not let a summary make claims not grounded in the topic's own verses.
* Do not adjudicate contested doctrine — present the text, flag it, defer to review.
* Do not render summaries in Literata, with accent, or in a filled card — Hanken, plain, labeled, subordinate to Scripture.
* Do not bake the passage window into `study.db` — compute it at runtime from `bible.db`.
* Do not attempt to review all 5,319 at once — high-traffic topics first, long tail summary-less until reviewed.
* Do not drop the "AI-generated, reviewed" label anywhere a summary appears.
* Do not build any in-app review UI, admin account, login, or server. Review is a local build-time harness on the author's machine, full stop.
* Do not bundle the review harness or the staging store into the app. Only the compiled, read-only `study.db` ships.
* Do not treat `reviewed_by` as an auth identity — it's a plain audit string.
