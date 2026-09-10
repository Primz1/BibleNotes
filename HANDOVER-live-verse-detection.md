# Handover — Live Verse Detection (and two side tasks)

Session of 2026-09-04 → 2026-09-07. Working tree, branch `integrate/up-to-date-apk`.
Nothing committed — every change below is uncommitted in the working tree.

---

## 0. The bottleneck, stated plainly

The remaining problem is **transcription accuracy**, and every iteration on it needs a
human to speak into the phone and report back. An agent cannot produce speech into the
device microphone, so the loop is: change code → rebuild (~2–4 min) → install → *human
records* → read logcat. That loop ran three times this session. Budget for it, and batch
as many hypotheses as possible into each run.

The device log is the only real evidence. Get it with:

```bash
export ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
"$ADB" logcat -s ReactNativeJS:V | grep live-verse
```

---

## 1. What was wrong, and what was measured

A Phase 0 run on the Galaxy A15 (`R5CX114B23R`) on 09-07 produced the only hard data we
have. Verbatim:

```
c0  1.9s rms0.049 q0 | John 4/m      | This is a test to find out if what Jesus said in John 4
c1  2.6s rms0.045 q0 | John 4:17/h   | What Jesus said in John 4 verse 17 is actually what is
c2  2.7s rms0.044 q0 | —             | 17 is actually what is recorded in Fesamo True Vessan.
c3  2.3s rms0.045 q0 | Psalms 2:9/h  | In verse Psalm 2 verse 9 to find out what this is about.
c4 19.7s rms0.046 q0 | Revelation 7/m| 9. To find out what this is about, we have to go to Revelati
c5  2.0s rms0.052 q3 | Revelation 7/m| We have to go to Revelation 7, verse 3 to 4. Then we figure

transcribe  p50 2317 ms  p90 19718 ms  max 19718 ms
realtime factor 0.73
max queue depth 3, dropped 0
model reloads mid-session 1
carry-over 0  ** none — §4 context not threaded? run is INVALID **
latency from window start  p50 8902 ms  p90 25986 ms
```

Four findings, each traced to a cause:

1. **"Only the first one was live."** One window took 19.7s. Not slow transcription —
   `model reloads mid-session 1`. Whisper was unloaded *during* the recording and reloaded
   from disk. The queue backed up to 3 behind it and never recovered.
2. **The 10s/8s window meant nothing could surface for ~9s.** The hop is the latency
   floor. The user's first test clips were 0:09 and 0:11 — shorter than one window, so
   everything landed in the stop-time flush.
3. **"Fesamo True Vessan"** is `tiny.en` hearing *"First Samuel two verse one"*. This was
   originally misdiagnosed (by the user and briefly by me) as a parser bug for
   "first Samuel". It is not — the parser handles every spelling of that I could
   construct. It is an ASR failure.
4. **Two genuine parser bugs**, both reproduced from the log text.

---

## 2. Changes made — all `tsc` clean, 457 tests / 34 suites passing

### Latency

| File | Change |
|---|---|
| `live/pcmChunker.ts` | window/hop defaults **10s/8s → 6s/3s** |

The hop is the latency floor. Duty cycle goes ~22% → ~37% of a core at the measured
1.8s-per-10s-window rate; overlap improves 2s → 3s, so boundary truncation gets *better*,
not worse. Still constructor parameters — retune, don't rewrite.

### The 19.7s stall — the important one

| File | Change |
|---|---|
| `lib/memory/whisperLifecycle.ts` | added `hold()` / `releaseHold()` to `IdleUnloader` |
| `transcription/whisper.native.ts` | `holdWhisperModel()` / `releaseWhisperHold()` |
| `transcription/whisper.ts` | web no-ops |
| `live/liveSession.ts` | holds from construction, releases in `stop()` |

Root cause: live mode transcribes ~2.3s out of every 3s, so it is **idle in the gaps**.
`handleMemoryPressure()` → `releaseIfIdle()` correctly refuses mid-job but fires happily
in a 0.7s gap. On a 4 GB A15 with bible.db resident, that is routine. A held model now
declines both the idle timer and `releaseIfIdle`. Counted, so nested holds are safe.

Covered by 4 new tests in `lib/memory/__tests__/whisperLifecycle.test.ts`.

### Whisper configuration

| File | Change |
|---|---|
| `whisper.native.ts` | `LIVE_WHISPER_PROMPT` rewritten; added `temperatureInc: 0` |

The old prompt (`"Christian sermon quoting the Bible by book, chapter and verse."`)
described the domain without naming anything in it. Whisper's prompt is not an
instruction — it is a sample of expected text that shifts token probabilities. Nothing
pulled the decoder toward "First Samuel". The new prompt names the books that actually
garble (ordinals, long epistles) and shows a citation in each spoken shape.

`temperatureInc: 0` bounds the decode: on a failed quality check whisper.cpp retries at
rising temperature up to six passes, which is unbounded latency inside a real-time loop.
The stop-time pass still re-reads everything with retries enabled.

### Parser — `src/utils/parseSpokenReference.ts`, `src/utils/asrHomophones.ts`

| Input | Before | After |
|---|---|---|
| `Romans 2 this 19` | `Romans 2` (low) | `Romans 2:19` (**medium**) |
| `Revelation 7, verse 3 to 4` | `Revelation 7` (low) | `Revelation 7:3-4` (high) |
| `John four oh seven` | `John 4:0` → dropped | `John 4:7` (medium) |
| `Psalm one oh one` | — | `Psalms 101` (chapter wins) |
| `Genesis one oh five` | — | `Genesis 1:5` (105 impossible) |

- **`repairVerseSeparator`** — `tiny.en` drops the unstressed separator between two
  numbers; `this`/`these`/`thus`/`vs`/`v` are restored to `verse`, **only between two
  numerals**, where they cannot be doing ordinary work.
- **Comma before "verse"** — commas survive normalization on purpose (verse lists), but a
  comma *before* `verse` is a pause, not a list. Dropped only in that position.
- **Spoken leading zero** — "oh" digitizes to `0`, producing verse 0, which no book has.
  Disambiguated against `chapterCount`: joined reading wins when the book is long enough.

**Deliberate call, flag for review:** repaired citations are capped at **medium**, so they
appear as a confirmable chip rather than auto-inserting a ribbon. A repair is a reading of
what was *probably* said. If the product wants auto-insert, it is one line in
`parseSpokenReference.ts` (the `confidence` cap near the end of `parseSpokenReference`).

### UI

| File | Change |
|---|---|
| `TranscriptSheet.tsx` | detected spans carry their `DetectedReference`; tappable, reveals the verse in place |
| `live/LiveVerseChips.tsx` | entry/exit/layout animation, `ReduceMotion.System` |

The transcript previously tinted a whole *sentence* with `accentTint` — the exact fill the
project's Ink & Ribbon heuristic flags. Now underlined accent ink, no fill, and tapping
reveals the verse at the foot of the sheet (rather than navigating away — that sheet is a
decision point about where the whole transcript goes). Verse text is already on the
detection, so it costs no DB read.

The user asked for design from **21st.dev**. Worth knowing: it returned only React/shadcn/
Tailwind components (`npx shadcn add`), none installable in React Native, at ~0.5
confidence. Two patterns were worth taking and were applied natively (animated entry,
reduced-motion). Don't expect drop-in components from it for this codebase.

### Docs

`church-notes-live-verse-detection-build.md` — added **§14** recording the retune and the
findings. Note it says 6s/3s is now the configuration to gate, not 10s/8s.

---

## 3. What is NOT verified

**The last two builds have not been tested by a human.** The build installed at
`2026-09-07 10:44:06` contains the model pin, the prompt rewrite, `temperatureInc: 0`, and
both parser fixes. **No run has been made against it.** Everything in §2 is unit-tested and
type-checked; none of the on-device behaviour is confirmed.

The next run should check three numbers in the `[live-verse-phase0]` report:

- `model reloads mid-session` — must be **0** (was 1). This is the whole model-pin fix.
- `max queue depth` — must be **0** (was 3).
- p90 transcribe should collapse toward p50 (~2.3s) (was 19718 ms).

And the transcript text tells you whether prompt biasing worked: say **"First Samuel two
verse one"** and see whether it still comes back as "Fesamo True Vessan".

Run for **60+ seconds** — the reload hit around 0:30, so a short clip proves nothing.

---

## 4. The open problem: accuracy — fine-tuning setup (this pass)

Live mode is no longer pinned to `tiny.en`. The knobs for the accuracy pass:

| Knob | Default now | Notes |
|---|---|---|
| `liveWhisperModel` | **`base.en`** | Separate setting from batch. Tiny / Base / Small selectable under Settings → Live Scripture Detection when the beta is on. |
| Window / hop | model-aware | Tiny 6s/3s · Base **10s/5s** · Small 15s/10s (`live/liveChunkParams.ts`) |
| Prompt | **rolling** | Prior window's last 40 words + short book-name seed (`live/livePrompt.ts`). First window still uses the full static vocabulary prompt. |

Phase 0 report now opens with a config line, e.g.:

```
config model base.en  window 10s hop 5s  prompt rolling
```

**Still needs a human device run** — no phone was attached when this was wired. Same checks as §3, plus:

1. Download **Base (EN)** in Settings if it is not already on disk.
2. Enable Live Scripture Detection; confirm **Live: Base (EN)** is selected.
3. Speak for **60+ seconds**, including **"First Samuel two verse one"**.
4. Confirm logcat config line, `model reloads mid-session 0`, queue depth 0, and whether First Samuel still garbles.

A/B later: flip Tiny vs Base on the same spoken script; optionally force `promptMode: 'static'` in `LiveSession` construction to isolate rolling-prompt effects.

Next accuracy lever after Base clears (or fails) the latency bar: **VAD slicing** (handover §4 #1). Parakeet remains unproven.

---

## 5. Two side tasks from the same session

**(a) `vvv` in verse text — DONE and verified.** Alignment artifacts (`vvv`, `-`, `. . .`)
from the BSB interlinear were rendering literally. Root cause: `isPlaceholderSurface` only
ran on tagged `w` spans, missing three other shapes. Fixed in `scripts/lib/usj-words.mjs`
and `scripts/build-interlinear.mjs`; both `bible.db` and `interlinear.db` rebuilt and
verified clean (0 artifacts across 155,486 verse rows and 442,023 interlinear tokens).
Note these `.db` files are gitignored build outputs — they must be rebuilt, not committed.

**(b) Interlinear loses your place — DIAGNOSED, NOT FIXED.** Reported as "the bible does
not open on the selected verse when you switch to interlinear". Root cause found and never
implemented:

`enterInterlinear` / `exitInterlinear` in `BibleReader.tsx` set `pendingVerse` **from a
click handler**, so React batches it into the same render as `setInterlinear(true)`. The
consuming effect (`~line 469`) then runs in that same commit with a *stale* `loading:false`
and an `interlinearVerses` array that has not been refetched. `findIndex` returns -1 — but
`setPendingVerse(null)` has already run unconditionally, so the request is discarded before
the data arrives.

The `verseTarget` / `pendingJump` paths dodge this only by accident: they set
`pendingVerse` from *inside* an effect, which staggers it a render later, by which point
`loading` is true.

Suggested fix: call `setLoading(true)` in `enterInterlinear`/`exitInterlinear` alongside
the other state updates, so the guard sees a load in progress and defers. Alternative: stop
clearing `pendingVerse` when `index < 0`. **Neither has been written or tested.**

Note `BibleReader.tsx` shows as modified in git status but I did not edit it — that change
came from elsewhere and should be reviewed before committing.

---

## 6. Build and device notes (things that cost time)

- **Build arm64 only.** `.\gradlew.bat installRelease -PreactNativeArchitectures=arm64-v8a`
  — 4 ABIs compiles whisper.cpp four times; the A15 needs one. ~3 min vs 15+, APK 190 MB →
  113 MB. Pass it on the command line; do **not** edit `gradle.properties`, since shipped
  APKs want all four.
- The installed app is a **release** build, so JS is bundled — Metro reloads do nothing and
  every JS change needs a full rebuild.
- `:app:packageRelease` failed once with `IncrementalSplitterRunnable`. Fix: delete
  `app/build/outputs/apk/release`, `intermediates/incremental/packageRelease`,
  `intermediates/packaged_res/release` and rebuild. (Possibly self-inflicted — I had read
  the APK with Python to inspect the Hermes bundle.)
- **Don't try to verify JS changes by grepping the Hermes bundle.** Its string table packs
  and reuses overlapping spans, so substring hits are false positives; and non-ASCII
  strings are stored UTF-16, so ASCII probes give false negatives. I fell into both.
- Device logcat buffer caps at **5 MiB** (`logcat -G 16M` is refused) — short of the 45-min
  gate run.
- `adb` is not on PATH: `$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe`.
- The **web preview cannot exercise any of this**. `expo-file-system`'s `File`/`Directory`
  API has no web implementation (`this.validatePath is not a function`), so Interlinear,
  Study topics and all whisper paths are dead on web. Only `bible.db` (loaded via
  `SQLiteProvider`) works there.
