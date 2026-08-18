# Memory & Cache Cleanup — Report

Housekeeping to keep Church Notes lean over a long session (memory) and stop
scratch files piling up (disk). Two workstreams, one safety rule:

> **Only ever free things the app can regenerate by itself, offline.** If an item
> can't be proven regenerable offline, it is left alone.

Nothing here can delete a note, its recorded audio, or any database.

---

## What shipped

| Deliverable | File(s) |
|---|---|
| 1. Cache manifest (single registry + denylist) | `src/lib/storage/cacheManifest.ts` |
| 2. Sweep engine (launch / background / pressure / manual) | `src/lib/storage/cleanup.ts`, `src/lib/storage/fsPort.ts`, `src/lib/storage/recordingRegistry.ts` |
| 3. Memory lib (LRU, whisper lifecycle, image cache, pressure handler) | `src/lib/memory/lru.ts`, `whisperLifecycle.ts`, `imageCache.ts`, `memoryManager.ts` |
| 4. Route scratch writes through the manifest | `src/features/transcription/audioFiles.ts` (recording scratch), `src/features/references/verseContextCache.ts` |
| 5. Storage settings screen (Ink & Ribbon) | `app/storage.tsx` (+ link in `app/settings.tsx`) |
| 6. This report | `memory-cache-report.md` |
| Wiring | `app/_layout.tsx`, `src/components/BackgroundHousekeeping.tsx`, `src/features/transcription/whisper.ts`, `src/features/references/RibbonVerse.tsx` |
| Tests | `src/lib/storage/__tests__/*`, `src/lib/memory/__tests__/*` |

---

## Environment note (why some numbers are from an automated harness, not a device)

Per `AGENTS.md → Cursor Cloud specific instructions`, the GUI cannot run in this
cloud VM: the **web target is unsupported** (`expo-file-system` new API is
web-incompatible) and the **Android emulator cannot boot** under nested
virtualization. So on-device RAM graphs and cold-start stopwatch numbers can't be
captured here.

To still back every safety and shrink claim with **real numbers**, the sweep
engine is decoupled from `expo-file-system` behind a small `CacheFs` port and
exercised against a **real temp filesystem (real byte sizes + mtimes)** and a
**real SQLite `attachments` table (better-sqlite3)** in
`src/lib/storage/__tests__/cleanup.integration.test.ts`. Timer/eviction logic is
proven with fake timers. The full app also compiles and **bundles for Android**
(`npx expo export --platform android` → 8 MB Hermes bundle, exit 0).

`npm test` → **85 passed** (7 suites). `npx tsc --noEmit` → clean.

---

## Safety map (implemented in `cacheManifest.ts`)

**CACHE (clearable), with policy:**

| Category | Root | Policy | Active in this build? |
|---|---|---|---|
| `whisper-scratch` | `{cache}/recordings` | delete >24h + all on full sweep; **audio-gated** | Yes |
| `export-temp` | `{cache}/Print` (expo-print PDFs) | delete >1h + all on full sweep | Yes |
| `abandoned-download` | model/interlinear dirs + recording/print caches | `.part`/`.tmp`/`.download` >24h | Yes |
| `image-cache` / `thumbnails` | — | size-capped LRU | **No** — app renders no images, no `expo-image` |
| `logs` | — | 7-day roll | **No** — logging is console + Sentry, not files |
| `sentry-spool` | — | library default | **No** — managed by the Sentry SDK |

**NEVER CACHE (denylist — wins on any overlap):** `app.db` / `bible.db` /
`interlinear.db` and their `-wal`/`-shm`/`-journal` sidecars (matched by filename
**anywhere**), completed Whisper `*.bin` weights, the `{document}/audio` recordings
directory, and the `{document}/SQLite` directory. The overlap trap (audio) is
gated twice: a file in an audio-sensitive category is deleted only if **no
`attachments` row references it** *and* **it is not an in-progress recording**.

Reality-check adaptations (verified against installed libs, per the spec's rule 2):

- **Images:** `expo-image` is **not installed** and nothing renders images. Image
  cache/thumbnail categories are declared but inactive; `src/lib/memory/imageCache.ts`
  is a documented no-op (importing an absent module would break the Metro bundle).
  The verified API to wire when images are added is noted in that file.
- **FlashList:** `@shopify/flash-list` is **not installed**; all lists use RN
  `FlatList`/`SectionList`. No risky library migration was done here. The concrete
  memory win taken instead is the bounded chapter-context LRU (below).
- **Whisper scratch:** the pipeline reads the WAV into RAM and calls
  `transcribeData` — it does **not** write resampled/chunk scratch files. The one
  real scratch location is live-capture WAVs in `{cache}/recordings`, now owned by
  the manifest.

---

## Workstream A — Memory

1. **Whisper model lifecycle (biggest RAM item).** `transcribeAudioFile` now pins
   the model for the job (`noteStart`) and arms an idle timer on completion
   (`noteEnd`); after `WHISPER_IDLE_UNLOAD_MS` (90s) with no active job it calls
   `releaseWhisper()`. It **never** unloads mid-job, and a new job cancels a pending
   unload. Proven in `whisperLifecycle.test.ts`:
   - releases after the idle timeout when idle ✓
   - never releases while a job is active ✓
   - a job starting during the wait cancels the unload ✓
   - `touch()` (progress) pushes the deadline out ✓
   - `releaseIfIdle()` frees immediately when idle, no-op mid-job ✓
2. **Bounded LRU + a real consumer.** `LruCache` (entry cap + optional size cap +
   `trimByFactor`) backs `verseContextCache`, which memoizes the full-chapter
   "context" read that each expanded scripture ribbon used to re-fetch and retain.
   Capped at 12 chapters and registered with the memory manager (trimmed on
   pressure). LRU eviction/size-cap/trim proven in `lru.test.ts`.
3. **Memory-pressure + background signals.** `installMemoryManagement()` subscribes
   to `AppState` `memoryWarning` (iOS) and `change → background`. On pressure it
   drops the image memory cache (no-op today), unloads the idle Whisper model,
   trims registered LRUs (keep 50%), and runs an aggressive disk sweep. On
   background it trims LRUs (keep 75%) and runs a fuller sweep. Installed once by
   `BackgroundHousekeeping`.
4. **Audio player / listeners.** Audited: `SermonAudioPanel` already releases its
   `expo-audio` player on unmount / finish / toggle (`player.remove()`); no change
   needed. No leaking module-level growth found elsewhere (see the audit notes).

---

## Workstream B — Disk cache

- **One owner.** Live-recording scratch now resolves its directory from
  `cacheManifest.RECORDINGS_SCRATCH_SEGMENTS`; `LiveWavWriter` registers the file
  in the in-progress registry on create and unregisters on finalize-persist /
  cancel. `grep` for `Paths.cache` / temp writes shows the recording scratch is the
  only app-authored scratch writer, and it now routes through the manifest. Export
  temp is expo-print's own cache dir, declared as `export-temp`.
- **Eviction policy per category:** age + size-capped LRU, as tabled above.
- **When cleanup runs:** launch (cheap subset, **after first paint** via
  `InteractionManager.runAfterInteractions` — never on the startup critical path),
  background (fuller), pressure (aggressive), manual (Storage screen).
- **Never delete in-use files:** audio-sensitive categories cross-check the
  `attachments` table (`SELECT local_path …`) and the in-progress registry before
  any delete; the denylist is re-checked per file as defense-in-depth.

---

## Measured results (automated harness — real bytes)

From `cleanup.integration.test.ts`. Fixture: a temp tree with old/fresh whisper
scratch WAVs, an old/fresh export PDF, an old/fresh `.part`, a **referenced** (live)
recording, an **in-progress** recording, `app.db-wal` + `bible.db` sidecars sitting
inside a cache dir, and a complete `ggml-base.en.bin`.

**Non-aggressive sweep (launch/background):**

- Freed **19,000 bytes** across **3 files**: `whisper-scratch` 3,000 · `export-temp`
  4,000 · `abandoned-download` 12,000 (per-category accounting asserted).
- Kept by age policy: fresh WAV, fresh PDF, fresh `.part`.
- **Survived (sacred):** referenced recording (old-looking but live), in-progress
  recording, `app.db-wal`, `bible.db`, complete `*.bin`.

**Aggressive sweep (manual "Clear cache" / pressure):**

- Freed **23,100 bytes** across **6 files** (all cache regardless of age).
- **Survived (sacred):** same five protected items. `attachments` row count
  unchanged (1); referenced file still on disk. DB sidecars reported as skipped
  with reason `denylist`; live/in-progress audio skipped with reason
  `referenced-audio`.

> On device the absolute totals depend on real cache contents; the harness proves
> the *selection* is exact (which bytes are freed vs. protected) and byte
> accounting is correct.

---

## Acceptance criteria

| Criterion | Status | Evidence |
|---|---|---|
| No data loss, proven | ✅ | Integration test: `attachments` count unchanged, referenced audio + all DB files survive launch + background + manual sweeps |
| Cache actually shrinks; only CACHE categories change | ✅ | Freed 19,000 B (non-aggr.) / 23,100 B (manual); per-category accounting; protected items untouched |
| Whisper unloads when idle, not mid-job | ✅ | `whisperLifecycle.test.ts` (5 cases) |
| RAM stays flat over a long session | ⚠️ mechanism shipped, device graph not capturable | Idle unload + bounded chapter LRU + pressure trims + verified audio-player teardown. On-device RAM plot needs a device/emulator (blocked in this VM) |
| Startup not delayed | ✅ by construction | Launch sweep runs in `InteractionManager.runAfterInteractions`, off the startup gate; not in `initDatabase`/splash path. Cold-start stopwatch needs a device |
| Denylist holds | ✅ | `cacheManifest.test.ts` + integration test: fake `app.db-wal` in a cache dir and an old-looking-but-referenced audio both survive |
| Every temp write goes through the manifest | ✅ | Recording scratch routed via manifest; audit shows no other app-authored temp writers; export temp declared |
| Storage screen: correct breakdown, clears only cache, reports MB, no accent | ✅ | `app/storage.tsx` — Recordings / Study & Bible / Cache + total; Clear cache → `runManualClearCache`, shows freed MB; flat typographic list, hairline dividers, **no accent** |

⚠️ = implemented and unit-verified where possible; the purely on-device
measurement (RAM-over-time plot, cold-start delta) cannot be captured in this
headless cloud VM (no bootable emulator). The mechanisms are in place and covered
by tests for their logic.

---

## Do-NOT list — honored

No provably-non-regenerable deletion; no audio deleted without the `attachments` +
in-progress cross-check; databases and their sidecars and completed
`interlinear.db`/model weights untouched; whisper never unloaded mid-job; launch
sweep deferred off the startup path; no new temp files outside the manifest; the
Storage screen is flat Ink & Ribbon with no accent and no "delete recordings"
action.
