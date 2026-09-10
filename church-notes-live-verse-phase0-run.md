# Live Verse Detection — Phase 0 Run Protocol

Companion to `church-notes-live-verse-detection-build.md` §6. The code is built; this is how the gate actually gets decided.

**Device on hand:** Samsung Galaxy A15 5G (SM-A156U), `R5CX114B23R`. Worth saying out loud: this is a mid-range chip, which makes it a *better* Phase 0 target than a flagship. If Tiny clears the bar here, it clears it for most of the audience. If it only clears on a fast phone, the feature doesn't really work.

`adb` is not on PATH. Every command below assumes:

```bash
export ADB="$LOCALAPPDATA/Android/Sdk/platform-tools/adb.exe"
```

---

## 0. Before you start — three things that invalidate a run

**Download the Tiny model first.** Settings → Transcription → tap Tiny to download it. Live mode pins `tiny.en` regardless of your batch-model choice, and `ensureWhisperModel` downloads on demand — you do not want that happening in the first thirty seconds of a sermon.

**Unplug the phone for the run.** USB charges it, which makes the battery leg meaningless. Collect the numbers *after* you reconnect.

**Grow the log buffer, or you'll lose the run.** ~340 windows over 45 minutes is a lot of lines, and the default ring buffer will rotate the early ones away:

```bash
"$ADB" logcat -G 16M
```

Then clear it immediately before recording:

```bash
"$ADB" logcat -c
```

---

## 1. Smoke test first — two minutes, not sixty

Do not go straight to the long run. Confirm the loop works at all.

1. Settings → **Live Scripture Detection** → on.
2. Open a note, hit Record.
3. Say, slowly and clearly, leaving a beat between them:
   - *"Turn with me to John chapter 3 verse 16."*
   - *"Now look at Romans chapter 5 verse 8."*
   - *"Open your Bibles to Ephesians chapter 2 verse 8."*
4. Stop. Watch the note: ribbon verses should appear inline.

With the phone still plugged in, watch it happen live:

```bash
"$ADB" logcat -s ReactNativeJS | grep live-verse
```

You want lines like:

```
[live-verse] c3 1.8s rms0.041 q0 | John 3:16/h | turn with me to john chapter 3 verse 16
```

**What each field is telling you:**

| Field | Meaning | Bad sign |
|---|---|---|
| `1.8s` | how long that window took to transcribe | approaching or above 10s |
| `rms0.041` | loudness — is anyone speaking | `rms0.00x` on windows you spoke into (mic problem) |
| `q0` | windows waiting behind this one | climbing and never returning to 0 |
| `John 3:16/h` | detections, with tier | `—` on a window where you clearly cited something |

**If `q` climbs steadily, stop and tell me.** That means transcription is slower than real time on this chip, and no amount of the long run will fix it — the window size or the model has to change first.

---

## 2. The marked recording

You need 15–20 references and a record of when you said them. Structure it deliberately — three kinds, because the gate scores them separately:

**Plain citations** (~10). *"Turn to Philippians chapter 4 verse 13."* Ordinary, clearly spoken.

**Carry-over** (~5). Name a book and chapter once, then come back to it after a minute or two of other speech and say only the verse:

> *"Open your Bibles to Romans chapter 5."* … [talk about something else for 90+ seconds] … *"Now look at **verse 8**."*

This is the single most important group. It is what §4 exists for, and the report marks the whole run **INVALID** if none are found.

> **Say "verse 8", not "verse eight."** `BARE_VERSE` matches digits only while the citation path normalizes number words — a long-standing quirk in batch mode too. If you say it as a word, carry-over will not fire and you will be measuring the quirk instead of the feature. (Worth deciding separately whether to fix; don't let it contaminate this run.)

**Boundary cases** (~3). Say a book name, pause about a second, then the chapter and verse — so the reference has a good chance of falling across a window edge:

> *"…and Paul writes in Romans"* … *"chapter 8 verse 28."*

**Marking the times:** easiest is to read from a script and glance at the recorder's clock as you begin each reference, jotting `m:ss`. If you'd rather not, skip it — the report gives a window-relative latency reading without any ground truth. It's pessimistic (measured from the start of the window rather than the moment you spoke), so treat it as an upper bound.

Talk normally between references. Silence matters too: leave a few genuinely quiet stretches, because hallucination-on-silence is one of the things being measured and a run with no silence in it won't show that.

---

## 3. The live run

```bash
"$ADB" logcat -c
"$ADB" shell dumpsys batterystats --reset
"$ADB" shell dumpsys battery          # note "level"
```

Unplug. Record for 45–60 minutes. Stop the recording in the app.

Reconnect, then collect:

```bash
"$ADB" shell dumpsys battery                       # level again — the delta is the number
"$ADB" shell dumpsys thermalservice                # look for throttling status
"$ADB" logcat -d -s ReactNativeJS > live-run.txt   # includes the end-of-run report
```

The report prints at stop under `[live-verse-phase0]`.

---

## 4. The control run — don't skip this

§6a is explicit that the battery bar was originally stated against the wrong baseline. Live mode does **not** replace the stop-time transcription; it runs *in addition* to it. So the honest comparison is:

- **Live session** = chunked Tiny pass for the full real-time duration **+** the full batch pass afterward
- **Control** = the full batch pass alone

Repeat §3 with **Live Scripture Detection off**, same length, same room, same starting battery level if you can. Let the stop-time transcription finish before reading the battery.

Two runs, roughly two hours plus transcription. It does not have to be one sitting, but both legs should be the same day and same conditions — comparing a cold morning run against a hot afternoon one tells you nothing.

---

## 5. Reading the result

The report is scored against these:

| Bar | Pass |
|---|---|
| Recall | ≥80% of references |
| Latency | under ~8s |
| Boundary loss | under 10% after overlap/dedupe |
| Carry-over | present and non-trivial — **zero invalidates the run** |
| Battery | live total no worse than ~1.5–2× control total |
| Thermal | no throttling observed |

The report flags `** cannot keep up **` if transcription is slower than the audio it consumes, and `** INVALID **` if carry-over came back empty.

**Send me the whole report, not a verdict.** §6 asks for actual numbers, and the gate outcomes branch on *which* bar failed and by how much — latency failing is a copy-and-expectations problem, battery failing is a constraint problem, boundary loss failing sends us to VAD, and carry-over failing means something is wrong with the build rather than with the feature.

Also worth pasting: a handful of raw `[live-verse]` lines from around any reference that was missed. The window text is in there, so a miss usually explains itself — Whisper misheard the book name, or the reference genuinely straddled an edge.

---

## 6. If something looks wrong mid-run

- **`q` climbing** → transcription slower than real time. Stop; window size or model needs changing before more data is worth collecting.
- **Every window `ERR`** → almost certainly the Tiny model isn't downloaded, or the build isn't a dev/EAS build with whisper linked.
- **Ribbons appear but the note is on screen and nothing shows** → the note screen drains the queue; if you were on another tab the whole time they'll land when you return. Expected, not a bug.
- **Phone hot to the touch** → note it and keep going if it's tolerable; that's the thermal leg reporting itself. Stop if it's throttling hard.
