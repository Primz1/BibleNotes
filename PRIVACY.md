# Privacy Policy — Church Notes

**Effective date:** August 5, 2026  
**Contact:** hello@churchnotes.app

## Summary

Church Notes is offline-first. Your notes, sermon audio, transcripts, and Bible data live on your device in local storage (SQLite and app files). The app works fully without an account and without a network connection. We do not sell your data, show ads, or run advertising trackers.

## What stays on your device

By default, the following never leave your phone or tablet:

- **Notes, folders, tags, speaker fields, favorites, and scripture references** stored in the local app database
- **Sermon audio recordings and their transcripts** stored as local files and database rows
- **Bundled Bible translations and Strong’s lexicon data** (and optional interlinear data after you download it once)

You can use the full core product offline. Nothing in that default path is uploaded to our servers — we do not operate a user-content cloud for the current release.

## On-device transcription (Whisper)

Recording and transcription run on your device using Whisper (via whisper.rn). **In the default path, audio is processed locally and does not leave your device.** Scripture references suggested from a transcript are generated on-device; you confirm what is added to a note. This is intentional: sermon audio stays private unless you later opt into a separate cloud feature.

## What may leave the device (opt-in or diagnostics only)

Most users send nothing. The only cases where data can leave the device are listed below.

### Crash reporting — Sentry

We use **Sentry** (Functional Software, Inc. / [sentry.io](https://sentry.io)) as a processor to diagnose crashes and errors in production builds.

**What may be sent:** stack traces, device and OS information, app version, approximate technical metadata (which can include IP address as processed by Sentry), and limited diagnostic fields we whitelist (for example screen name or error code).

**What we scrub:** note bodies, transcript text, and similar free-form content are stripped from error extras and request payloads before send. We do not intentionally attach your sermon audio to crash reports. Session replay, when enabled, is configured to mask on-screen text and media so note and scripture content are not readable in replays.

Crash reporting is for product reliability, not advertising.

### Optional interlinear download

If you choose to download the optional Greek/Hebrew interlinear pack, your device fetches a public data file (hosted as a release asset) over the network. That download is reference data only — not your notes or audio.

### Cloud sync (not available in this release)

Cloud sync (previously prototyped with PocketBase) is **disabled** for this release. There is no account to create and no sync of notes to a server. If we enable sync later, we will update this policy before that feature launches and will describe what is sent, to which host, and how to delete your account.

### Cloud transcription & LLM enrichment (not required; not fully shipped)

Settings may show placeholders for optional “cloud” enrichment (summaries/outlines) using your own API key. Those features are **not required** to use the app. If/when enabled: only transcript or note text you choose to send would leave the device — never audio in the described design — to the provider you configure (for example an OpenAI-compatible API). We will name the provider and retention implications in an updated policy before any default cloud path ships.

## What we do not do

- No ads in the app
- No sale of personal information
- No advertising identifiers or ad trackers
- No analytics profiles for marketing
- No requirement to create an account for core features

## Children’s privacy

Church Notes is a general-audience sermon and study tool. It is **not directed to children under 13**, and we do not knowingly collect personal information from children under 13. Do not use the app to create profiles for children under 13. Because the app can record audio, it is not offered in store “Kids” categories.

## Your rights (access, export, delete)

Because core data is on your device, you already control it:

- **Export:** use in-app share/export (for example Markdown or PDF) for notes you want to copy out
- **Delete:** delete notes or uninstall the app to remove local databases and recordings from that device
- **Access:** open your notes in the app; we do not hold a separate cloud copy in this release

**GDPR (EEA/UK and similar):** our legal bases for Sentry diagnostics are legitimate interests in keeping the app reliable, and for any future opt-in cloud features, your consent or contract as applicable. You may contact us about diagnostics.

**California (CCPA/CPRA):** we do not sell or share personal information for cross-context behavioral advertising. Many indie apps fall under statutory thresholds; we still state clearly that we do not sell your data.

## Microphone

The app requests microphone access only to record sermon (or other) audio for transcription on your device. You can deny permission and still use notes and Bible features without recording.

## Third-party processors (named)

| Processor | When | What |
|-----------|------|------|
| **Sentry** | Production crash/error reporting | Diagnostics as described above (scrubbed) |
| **Public release host** (e.g. GitHub Releases) | Only if you download optional interlinear data | Reference database file |
| **PocketBase host** | Not in this release | Would sync notes if enabled later |
| **Cloud LLM / transcription API** | Not required; placeholders only | Would be text you opt to send (never audio in the planned design) |

Cross-border processing may occur when a processor (such as Sentry) operates infrastructure in multiple regions.

## Contact

**hello@churchnotes.app**
