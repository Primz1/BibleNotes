# Store disclosure checklist — Church Notes

Fill App Store Connect / Google Play Console so answers **match** `PRIVACY.md`.  
This release: **local-only notes**, on-device Whisper, **Sentry** diagnostics, **no accounts**, **no ads**.

Update `hello@churchnotes.app` if you change `src/legal/contact.ts`.

---

## Hosted URLs (required for stores)

Publish these over HTTPS (GitHub Pages, your site, etc.) and paste the URLs into the consoles:

| Document | Repo source | Example public path |
|----------|-------------|---------------------|
| Privacy Policy | `PRIVACY.md` / in-app Privacy | `https://YOUR_DOMAIN/privacy` |
| Terms of Use | `TERMS.md` / in-app Terms | `https://YOUR_DOMAIN/terms` |

Simple static HTML copies live in `legal/privacy.html` and `legal/terms.html` for easy hosting.

---

## Apple — App Privacy (nutrition label)

**Data Not Linked to You** (typical for this build):

| Data type | Collected? | Notes |
|-----------|------------|--------|
| Crash Data / Diagnostics | **Yes** | Sentry — used for App Functionality / Analytics (diagnostics), not advertising |
| Email / Name / Phone | No | No accounts |
| Photos / Audio | No *as collected by you* | Audio stays on device; you do not upload it |
| Product Interaction / Usage Data | No (beyond crash diagnostics) | No marketing analytics |
| Advertising Data | No | |

**Tracking:** No (no ATT tracking for ads).

**Privacy Policy URL:** required — your hosted `PRIVACY.md`.

---

## Google Play — Data Safety

| Question | Answer for this release |
|----------|-------------------------|
| Does your app collect or share user data? | **Yes** — diagnostics via Sentry |
| Is all data encrypted in transit? | Yes for Sentry HTTPS |
| Can users request deletion? | Local data: uninstall / delete notes. No cloud account. |
| Data types | **App info and performance → Crash logs / Diagnostics** |
| Collected / shared | Collected (Sentry as processor); not sold |
| Purpose | App functionality / fraud prevention / analytics (stability) — not advertising |
| Microphone | Declared permission; purpose = record sermons for **on-device** transcription |

**Data safety form must not claim “no data collected”** if Sentry is enabled in production.

---

## Microphone purpose strings

Already set in `app.json` (keep them specific):

- iOS `NSMicrophoneUsageDescription`: records audio so sermons can be transcribed **on device**
- `expo-audio` `microphonePermission`: same idea

Android: `RECORD_AUDIO` — justify in Play Console as on-device transcription only.

---

## Age rating / children

- **Not** directed to children under 13 (see Privacy Policy)
- Do **not** enroll in Kids categories (microphone / recording)
- Answer age questionnaires honestly (mature themes usually N/A; user-generated audio possible)

---

## Account deletion

**N/A this release** — no cloud accounts. When PocketBase sync ships: in-app delete + web deletion URL required.

---

## Quick consistency checks before submit

- [ ] Hosted Privacy URL loads and matches in-app Privacy
- [ ] Hosted Terms URL loads (recommended)
- [ ] Sentry declared on both stores
- [ ] Mic purpose matches Privacy “Microphone” section
- [ ] No claim of “completely offline / zero network” without mentioning Sentry + optional downloads
- [ ] Support email works
