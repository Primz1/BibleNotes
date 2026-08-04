# Privacy Policy — Church Notes

Church Notes is offline-first: your notes, folders, tags, scripture references,
and audio recordings live on your device by default and work with zero
network connection. This policy describes exactly what stays local, what's
optional, and what a small set of third-party services (crash reporting,
Bible/lexicon data) see.

## What stays on your device

- **Notes, folders, tags, and scripture references** are stored in a local
  SQLite database (`app.db`) on your device and are never uploaded anywhere.
- **Sermon audio recordings and their transcripts** are stored as local files
  and database rows on your device and never leave it.
- **Transcription runs entirely on-device**, using Whisper (`whisper.rn`).
  Recording, transcription, and scripture-reference extraction from the
  transcript all work with no network connection. Extracted references are
  suggestions you confirm before they're added to a note — nothing is
  inserted automatically.
- **Bible and lexicon text** (translations, Strong's numbers, cross-references)
  is bundled with the app or downloaded once from a public GitHub release
  (the Interlinear dataset) and read locally from then on — see
  [ATTRIBUTION.md](ATTRIBUTION.md) for the full list of sources and licenses.

## Sync

Church Notes is **local only** — there is no account to create and no cloud
sync. Settings → Sync says exactly this. Cloud sync was prototyped but is
disabled for this release rather than shipped with a known gap (it could
silently fail to bring a note over to a second device), and may return in a
future version once that's fixed properly.

An on-device or bring-your-own-key cloud enrichment mode (for generating
summaries or outlines from a transcript) is planned but **not yet
implemented** — the options visible in Settings today are placeholders. When
this ships, it will follow the same rule as everything else here: transcript
text only, sent only when you explicitly enable it, never audio.

## Crash reporting (Sentry)

Church Notes uses [Sentry](https://sentry.io) to catch crashes and errors in
production builds so problems can be fixed. What's collected:

- Stack traces, device/OS info, and app version, to diagnose what broke.
- Session replay (a masked recording of on-screen activity around a crash) —
  by default this **masks all text, images, and vector graphics**, so note
  content, transcripts, and scripture text are not visible in replays.
- Crash reports are scrubbed before they leave the device: only a small,
  fixed set of diagnostic fields (like which screen or feature failed) are
  attached to an error — note content, transcript text, and full request
  bodies are stripped and never sent to Sentry.
- Crash reporting only runs in production builds, not during local
  development.

## Third-party data sources

Bundled Bible translations (WEB, WEBBE, BSB, ASV, KJV) and the Open
Scriptures Strong's lexicons are all public-domain. No copyrighted
translations or lexicons are bundled. Full source and license details are in
[ATTRIBUTION.md](ATTRIBUTION.md).

## Questions

This app does not collect analytics beyond the crash reporting described
above, does not show ads, and does not sell or share data with third parties
beyond the services named in this document.
