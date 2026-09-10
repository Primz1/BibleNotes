# Church Notes — Live Verse Detection Build Spec

**Feature:** while a sermon recording is actively in progress, detect spoken Scripture references and surface them live — as ribbon verses / confirmable chips — inside the note being taken, instead of waiting for the recording to stop.

**Status:** New build. Feature-flagged. Treat as **beta and reversible** — if Phase 0's acceptance test fails, or if it clears the bar but proves not worth the battery/complexity cost in real use, this must be disable-able (and eventually removable) without touching the existing batch recording→notes pipeline, which stays the default and the fallback.

**Revision:** v3, 2026-08-28. v1 was reviewed against the real codebase and several "reuse unmodified" claims did not hold — see §12. **§11a is now decided: ribbon verses only.** §11b stands at batch parity. Phase 0 is built and the feature is built on top of it; the gate run itself is still outstanding (§13).

**Inspiration / non-goal:** Pewbeam does this for church projection with cloud speech recognition + semantic (paraphrase-aware) matching. This spec is deliberately smaller: on-device only, deterministic parsing only (project principle — see §10 of the handoff doc), no projection output, no semantic matching. Exact-ish spoken references only, same detection logic already built for batch mode.

---

## 0. Reused vs. new — read this first

**Reused, genuinely unmodified:**
- Confidence tiers (High → auto ribbon verse, Medium → confirmable chip, Low → discard) and the tier assignment in `detectReferences.validate()` — carry-over and fuzzy paths are already capped at medium there, which is exactly right for live mode.
- Ribbon verse rendering (2px accent left-rule, Literata body, mono verse number).
- `attachments` table / "add & keep audio" behavior.
- The block schema. Live-detected refs are ordinary `scripture` blocks — **this feature needs no `app.db` schema change at all.**
- `parseSpokenReference` and the homophone/common-word-book machinery underneath it.
- The audio capture path. PCM already arrives in JS (§2), so live mode taps it rather than replacing it.

**Reused, but with a required change — one detector, two callers:**
- `scanTranscript.ts` gains **optional carry-over context in and out** (§4). This is a signature change, not a fork. Batch mode passes nothing and must behave byte-identically; its existing tests are the proof. **Do not duplicate this file.** v1 of this spec said "unmodified" — that was wrong, and building to it produces a live mode whose carry-over never fires (§12, finding 1).
- `detectReferences.ts` gains a **new exported entry point for per-chunk scanning** that validates against `bible.db` but skips quotation recovery (§4a). The existing `detectReferences()` is untouched and still what batch mode calls.

**New, this spec:**
- Rolling-chunk audio capture + transcription *during* active recording (today's pipeline transcribes once, at stop).
- A chunk scheduler that feeds each finalized chunk's text into the detector as it becomes available, serialized against the app-wide whisper lock (§7).
- A session-scoped reference ledger for cross-chunk deduplication (§2a).
- Incremental block insertion (append-as-you-go).
- A live-mode insertion ledger, so undo works per chunk and so the stop-time "add transcript to note" flow cannot double-insert content already placed live (§3a, §6).
- A Settings toggle: **"Live Scripture Detection (Beta)"**, default **off**. Batch mode (current behavior) remains the default and unaffected by this feature's existence.

**Claimed as reused in v1, but does not exist — treat as new work or descope:**
- **Per-chunk undo.** The editor's undo is whole-document snapshots (`useEditorHistory.ts`, `MAX_STACK = 60`, deep JSON clone per step); the batch path uses an entirely different mechanism (`undoBasketInsert` + `UndoToast`). Neither gives per-chunk undo for free. See §3b.
- **An inline "confirmable chip."** Medium tier today renders in `DetectedReferencesStrip` — a post-hoc review panel, not an inline chip. See §5a.

---

## 1. Architecture

```
[recording active]
     │
     ▼
[onBuffer PCM ──▶ ring buffer] ── sliced into overlapping chunks ──▶ [whisper.rn transcribe chunk]
                                                                              │   (serialized —
                                                                              │    single native context)
                                                                              ▼
                                                    [scanTranscript — carry-over context threaded in/out]
                                                                              │
                                                                              ▼
                                                    [scanChunkReferences — validate vs bible.db,
                                                     no quotation recovery]
                                                                              │
                                                                              ▼
                                                       [session ledger — cross-chunk dedup]
                                                                              │
                                                     ┌────────────────────────┼────────────────┐
                                                     ▼                        ▼                ▼
                                                  High tier              Medium tier       Low tier
                                              (auto ribbon)          (confirmable chip)    (discard)
                                                     │                        │
                                                     ▼                        ▼
                                        [append to note as live block; insertion recorded
                                         in the live ledger for undo + stop-time reconciliation]
```

Recording continues uninterrupted throughout; chunk processing runs alongside it, not blocking it.

---

## 2. Chunking strategy

**The capture side is cheaper than v1 assumed.** PCM already flows through JS: `RecorderHost` receives raw int16 buffers in `useAudioStream`'s `onBuffer` callback and appends them to `LiveWavWriter`. Live mode adds a second consumer of that same callback — a ring buffer — so there is **no disk round-trip and no WAV re-read**. At 16 kHz mono int16 a 10s window is ~320 KB. `ctx.transcribeData` already accepts raw PCM, which is what the batch path feeds it.

**Do not** re-read the in-progress WAV from disk to build chunks, and **do not** add a second `useAudioStream`. One stream, one writer, one ring buffer, all fed from the existing callback.

- **Window size:** 10s chunks, 2s overlap between consecutive chunks (i.e. each chunk covers audio from `t` to `t+10s`, next chunk starts at `t+8s`). These numbers are a starting point, not fixed — Phase 0's acceptance test (§6) determines whether they hold or need adjusting per device/model.
- **Model:** default to **Tiny** (`tiny.en`) for live mode specifically, regardless of the user's batch-mode Whisper model setting in Settings. Live mode has a harder latency budget; Tiny is the safer default. If Phase 0 testing (§6) shows Base also clears the bar, expose Tiny/Base as a live-mode-specific setting — do not silently reuse the batch-mode model setting for live mode without confirming it also meets the live latency bar.
- **VAD note:** if whisper.rn exposes voice-activity/silence-boundary detection, prefer segmenting on natural pauses over fixed time-slicing — this reduces mid-reference truncation ("John 3:" cut from ":16") *and* reduces the hallucination-on-silence problem in §6. Flag as an improvement path if fixed-time-slicing proves lossy in Phase 0, but ship fixed-time-slicing first if VAD integration is nontrivial — don't block the whole feature on it.

### 2a. Deduplication — session-scoped, not overlap-scoped

v1 specced dedup only across the 2s overlap. That is not enough, because **both existing dedup layers are per-call**: `scanTranscript` holds a `seen` set for the duration of one call, and `detectReferences` holds another. In batch mode one call covers the entire sermon, so a reference preached three times inserts once. Per-chunk calls reset both sets every 8 seconds.

Live mode therefore needs a **session-scoped ledger** — one `Set` of `bookId:chapter:verseStart:verseEnd` keys, created when the recording starts and discarded when it ends — consulted before any insertion. This restores parity with batch mode.

**Acceptance:** a reference spoken at minute 5 and again at minute 30 of the same recording produces exactly one ribbon verse, matching what batch mode produces for the same audio. (See §11 for the open question on whether that parity is actually the behavior Jeremy wants.)

---

## 3. Incremental insertion model

Live mode appends a new paragraph block (or extends the current one) **per finalized chunk**, using the same O(1)-append discipline as the editor's existing performance mandate (§5.1 of the app spec) — no re-parsing or re-rendering the whole document per chunk. Ribbon verses render inline at the point in the block where the reference was detected.

**Do NOT:**
- Re-parse the entire accumulated transcript on every chunk arrival. Each chunk is scanned once, independently, apart from the threaded carry-over context (§4).
- Block the recording UI or audio capture while a chunk transcribes/scans — this must run off the main thread / async, same as existing whisper.rn usage.
- Write directly to `app.db` on every chunk without debounce (300–500 ms, same as the block editor's typing persist). Chunk arrival every ~8s is already sparse, but the debounce also coalesces the ref-detection writes that follow each chunk.

### 3a. Reconciling with the stop-time flow — mandatory

**v1 assumed batch mode auto-inserts the transcript at stop. It does not.** Today the transcript stays on the attachment (`SermonAudioPanel`: *"Transcript stays on the attachment — do not append into the note body"*). It reaches the note only when the user opens `TranscriptSheet` and explicitly picks a destination and whether to keep the audio.

Under §11a's decision the prose hazard is gone — live mode never writes prose, so the transcript still arrives exactly once, through the path it always did. **The verse hazard remains:** `buildTranscriptBlocks` emits a scripture block for every high-tier reference in the transcript, so adding the transcript at stop would re-ribbon everything live mode already placed.

**Resolved by deduplicating on insert.** The note screen's `appendBlocks` already refused a scripture block whose reference the document contains; `SermonAudioPanel`'s own `appendBlocks` — the one the transcript actually travels — did not, and now does. Both use `noteHasScriptureRef`.

This also fixes a pre-existing case unrelated to live mode: inserting from the detected-references strip a verse already in the note used to add a second identical ribbon.

### 3b. Undo — resolved by §11a

Per-chunk undo was a problem only while every chunk wrote prose: full-document snapshots at ~340 chunks would have consumed the entire 60-step history and evicted the user's own typing steps.

With ribbon verses only, a sermon places tens of blocks, not hundreds, and each is a single ordinary `recordNow()` checkpoint — so undo removes the last placed ribbon and typing history survives. No separate mechanism, no ledger-driven removal, nothing new in the editor.

---

## 4. Chunk-boundary context — the load-bearing change

Two distinct problems live here. v1 conflated them and solved only the smaller one.

**Problem A — a reference split across a boundary.** "turn to Romans" ends chunk 1, "chapter five verse eight" begins chunk 2. v1's fix — carry the last ~3–5 words of the previous chunk into the next chunk's scan input — is correct for this, and stays.

**Problem B — carry-over state, which v1's fix does not address at all.** `scanTranscript` declares `ctxBook` and `ctxChapter` as locals initialized to `null` on every call. That state is the entire reason the function is a sequential walk rather than independent window matches — preachers name a book once and then say "verse twelve" for the next ten minutes. A 10s chunk is roughly 25 words; the book was named eight minutes and sixty chunks ago. Carrying trailing *words* forward cannot restore it.

Left unfixed, the `carry-over` candidate source never fires in live mode. Since every medium-tier detection in the codebase originates there, live mode would detect only outright citations — and Phase 0 would then fail the "≥80% of references" bar for a reason that has nothing to do with feasibility.

**Required change to `scanTranscript.ts`:**
- Accept an optional context argument carrying `{ bookId, chapter } | null`, used to seed `ctxBook` / `ctxChapter` instead of `null`.
- Return the final context alongside the candidates, so the caller can thread it into the next chunk.
- Batch mode passes nothing, receives the candidate array in whatever shape it already expects, and behaves **byte-identically**. The existing `scanTranscript.test.ts` suite passing unchanged is the acceptance test for that.
- Apply the same trust rule to seeded context that line-level parsing already applies: a common-word book (Job/Mark/Acts/Numbers) must not establish context from a passing mention. Seeded context inherits the trust decision made when it was set; do not re-derive it.

This is the same class of problem as the Nave's carry-over normalizer (§5.5 of the handoff doc) and the rule is the same: **book inherits, chapter is always explicit.** Reuse the pattern, don't invent a new one.

### 4a. Which detector entry point

"Feed the chunk into the existing detector" is ambiguous, and the wrong answer is expensive.

- `scanTranscript` alone is not enough — it does no `bible.db` validation, so nothing would be checked against real verse bounds and versification.
- `detectReferences` is too much — it also runs `findQuotations`, whose gates (`QUOTE_MIN_WORDS` 8, 12-word spans, uniqueness margin) were tuned against a whole transcript. Firing it on ~25-word chunks, ~340 times per sermon, on spans too short to be distinctive, produces exactly the noise those gates exist to suppress — and costs up to 12 FTS queries per chunk.

**Build a new exported function** in `detectReferences.ts` — e.g. `scanChunkReferences(bibleDb, text, translation, context)` — that runs `scanTranscript` with threaded context and validates each candidate through the existing `validate()`, and **does not** call `findQuotations`. `detectReferences()` itself is untouched.

Quotation recovery still happens once, at stop, on the full transcript, exactly as it does today.

---

## 5. UI behavior during live recording

- While recording is active and Live Scripture Detection is on, detected refs appear inline in the note **as the note is being built**, using the same ribbon-verse component as batch mode.
- A small, unobtrusive indicator near the record button shows live mode is active (e.g. a subtle pulsing dot or "Live" label in Hanken, no accent color — this is chrome, not Scripture, per Ink & Ribbon rules).
- If Live Scripture Detection is off (default), recording behaves exactly as it does today — zero visible change.

### 5a. Medium tier — the inline chip does not exist yet

v1 said "same confirmable-chip components as batch mode — no new visual language." There is no inline chip. Medium tier renders in `DetectedReferencesStrip`, a post-hoc review panel that appears after transcription.

Worse, that strip is a filled `surfaceSunken` card with a border, and its Insert control is an `accentTint` fill — i.e. the exact pattern the handoff's Ink & Ribbon review heuristic flags as a design regression (*"if a diff introduces `accent-tint`/`surface-sunken` as a selection fill, it's wrong"*). Reusing it wholesale propagates that.

**For v1 of this feature: only High tier goes inline.** Medium-tier detections accumulate in the session ledger and are presented in the existing strip at stop, unchanged from today. An inline chip is new design work; it is not in scope here and must not be improvised by the build agent.

---

## 6. Phase 0 — mandatory feasibility gate (build this first, as the actual first implementation step)

Before writing any of the UI in §5 or wiring incremental insertion into the real note editor, the build agent implements **only** the chunk → transcribe → detect loop, instrumented, and runs the acceptance test below. This is not a separate pre-project spike — it is step one of this build, and its output determines whether the rest of the spec proceeds as written, proceeds with adjusted parameters, or gets shelved.

**Build:** ring-buffer chunk capture (§2) → whisper.rn transcription → `scanChunkReferences` with threaded carry-over context (§4, §4a), with logging of:
- Per-chunk transcription latency
- End-to-end latency (spoken reference → detected ref), measured against a hand-marked test recording containing 15–20 spoken references (natural phrasing and quoted)
- References missed due to boundary cutting
- **Carry-over detections specifically** — count them separately from outright citations. If this number is zero, §4 was not implemented and the run is invalid; do not report its other numbers as meaningful.
- False positives, **split by cause**: genuine misparse vs. Whisper hallucination on a silent or near-silent chunk. Tiny on short windows containing pauses is a known hallucination source, and the ~50-token sermon prompt is a large fraction of a 10s chunk's context. This split is what decides whether VAD (§2) is worth pursuing.
- Model reloads mid-session. Between chunks the whisper idle-unloader's active-job count drops to zero, so an OS memory-pressure event can release the context and make the next chunk pay a full model load. Log it rather than be surprised by a latency spike. (The 90s idle timer itself will not fire at an 8s cadence.)
- Battery drain over a 45–60 minute continuous run — see §6a for the correct baseline.
- Device thermal state / any observed throttling over that same run.

### 6a. The battery baseline v1 got wrong

v1 set the bar at "no worse than ~1.5–2x the batch-mode control." That compares the wrong things. Nothing removes the stop-time full transcription, and nothing can: chunk output is Tiny-quality and boundary-lossy, and `attachments.transcript` is what "Read full transcript" and "Find verses" both read.

So a live session costs **chunked Tiny pass (running for the full real-time duration) + full batch pass afterward**, against a control of **the full batch pass alone** — which itself runs faster than real time.

**Measure and report both legs separately**, and state the bar as total live-session cost vs. total batch-session cost for the same audio.

**Acceptance bar (first cut — treat as adjustable once real numbers exist, confirm with Jeremy before treating a borderline result as pass/fail):**
- End-to-end latency under ~8s, ≥80% of references, on Tiny model
- Boundary-loss under 10% of references after overlap/dedupe
- Carry-over detections present and non-trivial (see above — a zero here invalidates the run)
- Total live-session battery drain no worse than ~1.5–2x the total batch-session control, measured per §6a
- No thermal throttling observed during the 45–60 min run

**Report the actual numbers back, don't just report pass/fail.** Include a short written summary: which bar(s) passed/failed, by how much, and what changing chunk size/model did to the results if multiple configurations were tried.

**Gate outcomes:**
- **All bars clear →** proceed to build §3–§5 as specced.
- **Latency fails but battery/thermal pass →** proceed, but reframe user-facing copy/expectations (e.g. don't imply "instant" anywhere in UI copy) — do not silently ship a slower feature under language that promises speed it doesn't deliver.
- **Battery/thermal fails →** proceed only with a hard constraint added: e.g. live mode auto-disables after N minutes, or requires the device to be charging. Confirm with Jeremy before choosing which constraint — don't unilaterally decide.
- **Boundary loss is high across reasonable chunk sizes →** do not ship fixed-time-slicing. Fall back to investigating VAD-based segmenting (§2) before continuing — flag this back rather than shipping a lossy detector.
- **False positives are dominated by hallucination-on-silence →** this is a VAD/gating problem, not a feasibility failure. Report it as such rather than shelving the feature.
- **Everything fails badly →** stop, report findings, do not build §3–§5. This is an acceptable outcome — the feature ships as "not worth it right now" and the Settings toggle / UI is never exposed to users. Existing batch mode is unaffected either way.

---

## 7. Concurrency — the single whisper context

whisper.rn holds **one** native context, and `useTranscriptionStore` is the app-wide lock that already exists to protect it. Calling in twice throws *"Context is already transcribing"* — a bug this codebase has already shipped and fixed once.

Live mode must:
- Serialize chunk transcriptions through a single queue. A chunk arriving while the previous one is still transcribing is queued or dropped — never dispatched concurrently.
- Not deadlock against the stop-time transcription: the live queue must be drained or cancelled before the full-recording transcription takes the lock (§10, test 6).
- Respect the existing guard in `RecorderControls` that refuses a new recording while an untranscribed one exists.
- Note that live mode loads `tiny.en` while the user's batch setting may be `base.en` or `small.en`; the context is released and re-initialised on model path change. That reload cost lands at stop, and belongs in the Phase 0 numbers.

---

## 8. Kill-switch / reversibility requirement

Because this is explicitly a "try it, ditch it if not worth it" feature:

- Everything new in this spec must live behind the **"Live Scripture Detection (Beta)"** Settings toggle, default off. Persist it the way `whisperModel` is persisted (its own settings file, not folded into the theme file).
- The toggle, if later removed, must be removable along with all live-mode code paths **without touching** the existing batch recording→notes pipeline or the block schema.
- The two shared-file changes (§4, §4a) are additive by construction: an optional parameter with a null default, and a new exported function. Removing live mode leaves both harmlessly in place, and batch mode never exercised either.
- **No `app.db` schema change.** This feature does not need one — live-inserted blocks are ordinary blocks, and the insertion ledger is session state, not persisted rows. If that ever stops being true, stop and re-confirm before adding a column.

---

## 9. Do-not list (full)

- Do not duplicate or fork `scanTranscript.ts`. One detector, two callers — the change in §4 is a shared, optional-parameter change, not a copy.
- Do not implement §4 as trailing-words-only and call carry-over done. That is Problem A; Problem B is the one that matters.
- Do not call `detectReferences()` per chunk — it runs quotation recovery (§4a).
- Do not re-parse the whole accumulated transcript per chunk.
- Do not write to SQLite per-chunk without debounce.
- Do not block audio capture or the recording UI while a chunk transcribes.
- Do not open a second `useAudioStream` or re-read the in-progress WAV from disk (§2).
- Do not dispatch two whisper transcriptions concurrently (§7).
- Do not push a per-chunk `recordNow()` checkpoint onto the editor undo stack (§3b).
- Do not build an inline medium-confidence chip in this pass (§5a).
- Do not leave both the live insertion path and the stop-time "add to note" path able to insert the same content (§3a).
- Do not silently reuse the user's batch-mode Whisper model setting for live mode without confirming it clears the live latency bar in Phase 0.
- Do not add semantic/paraphrase matching — deterministic parsing only, per project principle.
- Do not add any accent-colored UI chrome for the "live mode active" indicator — chrome is Hanken/no-accent, only Scripture gets the ribbon-red.
- Do not make any `app.db` schema change for this feature.
- Do not proceed past Phase 0 if the acceptance bar fails badly — report and stop, don't build the UI anyway "since it's mostly done."

---

## 10. Acceptance tests (for the full feature, post-Phase-0)

1. Recording with Live Scripture Detection **off** behaves identically to current batch mode — zero regressions. `scanTranscript.test.ts` passes unchanged.
2. Recording with it **on**: speaking a High-confidence reference results in a ribbon verse appearing inline within the Phase-0-validated latency window, without interrupting ongoing recording.
3. **Carry-over survives chunk boundaries.** "Open your Bibles to Romans chapter five" … [90 seconds of other speech] … "look at verse eight" produces Romans 5:8, at medium tier. This is the test that proves §4 was implemented rather than stubbed.
4. A reference spoken across a single chunk boundary (book name in one chunk, chapter:verse in the next) is still correctly detected, not dropped or duplicated.
5. **Cross-chunk dedup:** the same reference preached at minute 5 and minute 30 produces one ribbon verse, matching batch-mode output for the same audio.
6. Stopping the recording mid-chunk does not corrupt the note — the in-flight chunk either completes and inserts, or is cleanly discarded; no partial/garbled block is left behind, and the stop-time transcription acquires the whisper lock without error.
7. **No double insertion:** after a live session, the stop-time transcript flow cannot silently insert the same content again into the same note (§3a).
8. Undo after a live chunk insertion removes exactly that chunk's contribution (text + any refs) and leaves the user's own typing undo history intact.
9. Toggling the Settings flag off mid-way through a future session has no effect on already-recorded live-mode notes — they remain as normal blocks, editable exactly like any other note content.
10. Turning the feature off and (hypothetically) removing all live-mode code leaves batch mode fully functional with no dangling references to removed code paths.

---

## 11. Product decisions

**11a. What live mode writes into the note — DECIDED: ribbon verses only.**

Batch mode has a deliberate decision point: the transcript sits on the attachment until the user opens it and chooses a destination. v1 would have removed that by appending prose during the sermon. The decision instead is **option (b)**: live mode places only detected ribbon verses; the transcript prose still travels the existing stop-time path, unchanged.

What this buys, beyond being the smaller change: the prose only ever arrives once, so §3a's double-insertion hazard for *text* cannot occur; and detections number tens per sermon rather than ~340, so per-chunk undo stops being a problem — each placed ribbon is one ordinary undo step, which is the behavior a user would expect anyway.

What it does **not** remove: `buildTranscriptBlocks` emits a scripture block for every high-tier reference it finds, so the stop-time add would still re-ribbon verses live mode already placed. That is handled by deduplicating on insert (§3a).

**11b. Re-mention behavior — standing at batch parity.** §2a gives one ribbon per distinct reference per recording, matching what batch produces for the same audio. In a live, in-preaching-order note a preacher returning to a verse 25 minutes later arguably *should* ribbon again at that point. Parity is the reversible choice, the ledger counts repeats so the gate run will show how often it actually happens, and this can be revisited on data.

---

## 12. What changed in v2, and why

v1 was reviewed against the codebase on 2026-08-28. Findings, in order of severity:

1. **Carry-over would never have fired.** v1 declared `scanTranscript` reused-unmodified and proposed trailing-words as the boundary fix. `ctxBook`/`ctxChapter` are per-call locals; per-chunk calls reset them every 8 seconds, and trailing words cannot restore book/chapter state. Every medium-tier detection originates in that path. An agent obeying v1's §0 and do-not list would have shipped a structurally under-detecting feature that looks implemented — and Phase 0 would have failed the whole feature for the wrong reason. → §4, §0, test 3.
2. **Dedup was scoped to the overlap window.** Both existing dedup layers are per-call; batch mode dedupes across the whole sermon. Live mode as v1 specced it would emit duplicate ribbons that batch mode never produces. → §2a, test 5.
3. **v1's premise about batch mode was factually wrong.** Batch does not auto-insert at stop; the transcript stays on the attachment until the user explicitly adds it. "Same thing, sooner" therefore removes a decision point rather than accelerating one — and creates a double-insertion path v1 never accounted for. → §3a, §11a, test 7.
4. **The battery baseline compared the wrong things.** The stop-time full transcription cannot be removed, so live mode is additive, and the chunk pass runs for the full real-time duration while the batch pass runs faster than real time. → §6a.
5. **"Feed it to the existing detector" was ambiguous.** `detectReferences` also runs quotation recovery, tuned for whole transcripts and firing up to 12 FTS queries per call — noise and cost, ~340 times a sermon. → §4a.
6. **Undo was listed as reused; it is not.** Whole-document snapshots capped at 60 steps would have evicted the user's entire typing history. → §3b, test 8.
7. **The "confirmable chip" does not exist,** and the component v1 pointed at is itself an Ink & Ribbon regression. → §5a.
8. **The single whisper context needed an owner.** Known thrown error, existing app-wide lock, and a stop-time hand-off that can deadlock. → §7.
9. **Hallucination-on-silence** is a known Tiny-on-short-windows failure and the strongest argument for VAD; v1 counted false positives without splitting by cause. → §6.
10. **Chunking is cheaper than v1 assumed** — PCM already arrives in JS via `onBuffer`, and `transcribeData` takes raw PCM. No disk round-trip. → §2.

---

## 13. Build status — 2026-08-28

Built, `tsc` clean, 428 tests passing (134 in transcription).

**Phase 0 harness (§6):** `live/pcmChunker.ts` (rolling window slicer, pure, bounded retention), `live/boundaryText.ts` (§4 Problem A), `live/referenceLedger.ts` (§2a), `live/liveMetrics.ts` (the §6 instrument), `live/liveSession.ts` (serialized queue, threaded context). Shared-file changes: `scanTranscriptWithContext` (§4) and `scanChunkReferences` (§4a), both additive.

**Feature (§3, §5, §11a):** `live/liveDetectionStore.ts` queues high-tier detections; `note/[id].tsx` drains and places ribbons via the deduplicating `appendBlocks`; `RecorderControls` shows a Hanken, no-accent live marker with a mono count. Settings toggle added, default off, persisted in its own file.

**Still outstanding — the gate run itself.** Everything above is unmeasured. Required before this is offered to anyone: a dev build, a hand-marked 45–60 minute recording (15–20 references, some deliberately spanning a window boundary, some relying on a book named minutes earlier), and battery/thermal captured from the device across the run and across a batch-mode control on the same audio (§6a). `metrics.report()` prints at stop and marks the run **INVALID** if carry-over detections come back zero.

Building ahead of the gate inverts §6 deliberately, at Jeremy's call. The exposure is that Phase 0 tunes parameters the UI rests on — chiefly latency: placing a ribbon "where it was detected" assumes the note has not moved on, which an 8s result supports and a 15s backlogged result does not. Window size, hop and model are constructor parameters rather than constants precisely so that outcome is a retune, not a rebuild.

**Two findings from building it, for the run:**
- `BARE_VERSE` in `scanTranscript` matches digits only, while the citation path normalizes number words first. An established-context "verse seventeen" does not resolve; "verse 17" does. Long-standing batch behavior, but it bears directly on the carry-over recall the gate measures, and Tiny's number formatting is less predictable than Base's. Not changed — widening it alters batch mode too.
- `hydrateWhisperModel` was imported in `app/_layout.tsx` and never called, so the saved Whisper model reset to `base.en` every launch. Fixed while wiring the sibling hydrate for this feature's flag.

---

## 14. Changes from the first device test — 2026-09-05

First run on the A15 produced three findings. All three are fixed; none required a schema or architecture change.

**Detection only appeared at stop.** The hop *is* the latency floor — nothing can surface until the window carrying it closes — so at 10s/8s a verse named at 0:01 arrived at 0:09, and the test recordings (0:09, 0:11) ended before the first window ever closed. Retuned to **6s window / 3s hop** in `pcmChunker`'s defaults. Duty cycle goes from ~22% to ~37% of a core at the measured 1.8s-per-10s-window rate, and overlap improves from 2s to 3s. Still constructor parameters — §6 retunes, it does not rewrite.

**"Romans 2 verse 19" came back as "Romans 2 this 19".** The separator is short and unstressed and lands between two numbers the model is already straining on; `tiny.en` drops it regularly. Unrepaired, the citation degraded to a bare `Romans 2` at `low` — a chapter chip where a verse was preached. `repairVerseSeparator` in `asrHomophones.ts` restores it, **only between two numerals**, where these words cannot be doing ordinary work. Repaired citations are capped at `medium`: they are offered as a chip, never written unasked, and the label still names the verse. Promote to `high` only on gate-run evidence. Batch mode gets the same repair — it is the same normalizer — and the existing suites pass unchanged.

**The transcript marked references but did not lead anywhere.** `charRange` is a *sentence* span, rendered as an `accentTint` block — the fill the Ink & Ribbon heuristic flags, over a whole sentence. Now the span carries its `DetectedReference`, renders as underlined accent ink with no fill, and opening one reveals the verse in place at the foot of the sheet. In place rather than by navigating: the sheet is a decision point about where the whole transcript goes, and leaving it to check a verse abandons that decision. The verse text is already on the detection, so this costs no read.

**Still outstanding: the gate run itself (§6).** Everything above is still unmeasured. The retune above changes what the run will measure — 6s/3s is the configuration to gate, not 10s/8s.

**2026-09-07 accuracy pass:** live mode now defaults to **base.en** at **10s/5s** with a **rolling** prompt, selectable in Settings. See `HANDOVER-live-verse-detection.md` §4. Tiny 6s/3s remains available as the latency control. Gate whichever model is under test; report the config line so runs are comparable.

**Known, deliberately unchanged.** `BARE_VERSE` still matches digits only, so an established-context "verse seventeen" does not resolve while "verse 17" does. Widening it alters batch mode, which is a separate decision with its own evidence bar.

---

*This spec follows the project's standard spec DNA: deterministic over AI, reuse existing pipelines, explicit acceptance tests, explicit do-not lists, and — specific to this feature — an explicit, cheap exit ramp if it turns out not to be worth it. Per principle 4 (empirical verification before committing), every claim in §12 was checked against the real files rather than inferred.*
