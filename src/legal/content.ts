import { LEGAL_APP_NAME, LEGAL_CONTACT_EMAIL, LEGAL_EFFECTIVE_DATE } from './contact';

export type LegalSection = { heading: string; body: string };

export const privacySections: LegalSection[] = [
  {
    heading: 'Summary',
    body: `${LEGAL_APP_NAME} is offline-first. Your notes, sermon audio, transcripts, and Bible data live on your device in local storage (SQLite and app files). The app works fully without an account and without a network connection. We do not sell your data, show ads, or run advertising trackers.`,
  },
  {
    heading: 'Effective date',
    body: LEGAL_EFFECTIVE_DATE,
  },
  {
    heading: 'What stays on your device',
    body: `By default, the following never leave your phone or tablet:\n\n• Notes, folders, tags, speaker fields, favorites, and scripture references stored in the local app database\n• Sermon audio recordings and their transcripts stored as local files and database rows\n• Bundled Bible translations and Strong’s lexicon data (and optional interlinear data after you download it once)\n\nYou can use the full core product offline. Nothing in that default path is uploaded to our servers — we do not operate a user-content cloud for the current release.`,
  },
  {
    heading: 'On-device transcription (Whisper)',
    body: `Recording and transcription run on your device using Whisper (via whisper.rn). In the default path, audio is processed locally and does not leave your device. Scripture references suggested from a transcript are generated on-device; you confirm what is added to a note. This is intentional: sermon audio stays private unless you later opt into a separate cloud feature.`,
  },
  {
    heading: 'What may leave the device (opt-in or diagnostics only)',
    body: `Most users send nothing. The only cases where data can leave the device are listed below.`,
  },
  {
    heading: 'Crash reporting — Sentry',
    body: `We use Sentry (Functional Software, Inc. / Sentry.io) as a processor to diagnose crashes and errors in production builds.\n\nWhat may be sent: stack traces, device and OS information, app version, approximate technical metadata (which can include IP address as processed by Sentry), and limited diagnostic fields we whitelist (for example screen name or error code).\n\nWhat we scrub: note bodies, transcript text, and similar free-form content are stripped from error extras and request payloads before send. We do not intentionally attach your sermon audio to crash reports. Session replay, when enabled, is configured to mask on-screen text and media so note and scripture content are not readable in replays.\n\nCrash reporting is for product reliability, not advertising.`,
  },
  {
    heading: 'Optional interlinear download',
    body: `If you choose to download the optional Greek/Hebrew interlinear pack, your device fetches a public data file (hosted as a release asset) over the network. That download is reference data only — not your notes or audio.`,
  },
  {
    heading: 'Cloud sync (not available in this release)',
    body: `Cloud sync (previously prototyped with PocketBase) is disabled for this release. There is no account to create and no sync of notes to a server. If we enable sync later, we will update this policy before launch of that feature and will describe what note metadata and content are sent, to which host, and how to delete your account.`,
  },
  {
    heading: 'Cloud transcription & LLM enrichment (not required; not fully shipped)',
    body: `Settings may show placeholders for optional “cloud” enrichment (summaries/outlines) using your own API key. Those features are not required to use the app. If/when enabled: only transcript or note text you choose to send would leave the device — never audio in the described design — to the provider you configure (for example an OpenAI-compatible API). We will name the provider and retention implications in an updated policy before any default cloud path ships.`,
  },
  {
    heading: 'What we do not do',
    body: `• No ads in the app\n• No sale of personal information\n• No advertising identifiers or ad trackers\n• No analytics profiles for marketing\n• No requirement to create an account for core features`,
  },
  {
    heading: 'Children’s privacy',
    body: `${LEGAL_APP_NAME} is a general-audience sermon and study tool. It is not directed to children under 13, and we do not knowingly collect personal information from children under 13. Do not use the app to create profiles for children under 13. Because the app can record audio, it is not offered in store “Kids” categories.`,
  },
  {
    heading: 'Your rights (access, export, delete)',
    body: `Because core data is on your device, you already control it:\n\n• Export: use in-app share/export (for example Markdown or PDF) for notes you want to copy out\n• Delete: delete notes or uninstall the app to remove local databases and recordings from that device\n• Access: open your notes in the app; we do not hold a separate cloud copy in this release\n\nIf you are in the EEA/UK (GDPR) or similar jurisdictions: our legal bases for Sentry diagnostics are legitimate interests in keeping the app reliable, and for any future opt-in cloud features, your consent or contract as applicable. You may contact us to ask questions about diagnostics. California residents: we do not sell or share personal information for cross-context behavioral advertising.`,
  },
  {
    heading: 'Microphone',
    body: `The app requests microphone access only to record sermon (or other) audio for transcription on your device. You can deny permission and still use notes and Bible features without recording.`,
  },
  {
    heading: 'Third-party processors',
    body: `Sentry — production crash/error reporting (diagnostics, scrubbed as described above).\n\nPublic release host (for example GitHub Releases) — only if you download optional interlinear data (reference file only).\n\nPocketBase host — not used in this release; would sync notes if enabled later.\n\nCloud LLM / transcription API — not required; placeholders only; would be text you opt to send (never audio in the planned design).\n\nCross-border processing may occur when a processor (such as Sentry) operates infrastructure in multiple regions.`,
  },
  {
    heading: 'Contact',
    body: `Questions about privacy: ${LEGAL_CONTACT_EMAIL}\n\nDeveloper: ${LEGAL_APP_NAME}`,
  },
];

export const termsSections: LegalSection[] = [
  {
    heading: 'Agreement',
    body: `By downloading or using ${LEGAL_APP_NAME}, you agree to these Terms. If you do not agree, do not use the app. These Terms are a legal agreement between you and the developer of ${LEGAL_APP_NAME}.`,
  },
  {
    heading: 'Effective date',
    body: LEGAL_EFFECTIVE_DATE,
  },
  {
    heading: 'License to use the app',
    body: `We grant you a personal, non-exclusive, non-transferable, revocable license to use ${LEGAL_APP_NAME} on devices you own or control, for your own sermon notes, Bible study, and related personal or ministry use, subject to these Terms.`,
  },
  {
    heading: 'Your content',
    body: `You own your notes, recordings, transcripts, and other content you create in the app. We claim no ownership of your content. You are responsible for backing up content you care about (for example via export), especially while the app is local-only.`,
  },
  {
    heading: 'Acceptable use',
    body: `You agree not to misuse the app, attempt to disrupt services or other users, reverse engineer except where allowed by law, or use the app to violate any law — including laws about recording other people.`,
  },
  {
    heading: 'Recording laws (important)',
    body: `The app can record audio. You are solely responsible for complying with all applicable recording and privacy laws where you use the app, including obtaining any consent required from speakers or attendees (for example, one-party vs. all-party consent rules in various U.S. states and rules outside the U.S.). Public worship settings often involve different expectations, but you must not rely on this app or these Terms as legal advice. If you are unsure, get consent or do not record.`,
  },
  {
    heading: 'Bible text and reference data',
    body: `Bundled translations and lexicons are provided under their respective public-domain or open licenses. See in-app Credits and ATTRIBUTION in the project. Copyrighted commercial translations are not bundled. Scripture display does not create any affiliation with Bible publishers beyond those licenses.`,
  },
  {
    heading: 'No warranty',
    body: `THE APP IS PROVIDED “AS IS” AND “AS AVAILABLE,” WITHOUT WARRANTIES OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, AND NON-INFRINGEMENT. We do not warrant that transcription, reference detection, or study tools will be accurate or uninterrupted.`,
  },
  {
    heading: 'Limitation of liability',
    body: `TO THE MAXIMUM EXTENT PERMITTED BY LAW, WE ARE NOT LIABLE FOR INDIRECT, INCIDENTAL, SPECIAL, CONSEQUENTIAL, OR PUNITIVE DAMAGES, OR ANY LOSS OF NOTES, RECORDINGS, PROFITS, OR DATA, ARISING FROM YOUR USE OF THE APP. OUR TOTAL LIABILITY FOR ANY CLAIM RELATING TO THE APP IS LIMITED TO THE GREATER OF (A) THE AMOUNT YOU PAID US FOR THE APP IN THE TWELVE MONTHS BEFORE THE CLAIM OR (B) USD $0 IF THE APP WAS FREE.`,
  },
  {
    heading: 'Privacy',
    body: `Our Privacy Policy explains what stays on device and what limited diagnostics may be sent (for example to Sentry). It is incorporated by reference.`,
  },
  {
    heading: 'Children',
    body: `The app is not directed to children under 13. If you allow a minor to use the device, you are responsible for their use, including any recording.`,
  },
  {
    heading: 'Accounts',
    body: `This release is local-only: there is no ${LEGAL_APP_NAME} account. Store rules about in-app account deletion apply when/if cloud accounts ship; we will provide an in-app deletion path and required web URL at that time.`,
  },
  {
    heading: 'Changes',
    body: `We may update these Terms. Continued use after an update means you accept the revised Terms. Material changes will be reflected by updating the effective date and, when practical, an in-app notice.`,
  },
  {
    heading: 'Governing law',
    body: `These Terms are governed by the laws of the State of Florida, USA, without regard to conflict-of-law rules, unless mandatory consumer protections in your place of residence say otherwise. Courts in Florida shall have exclusive jurisdiction for disputes that are not required to be heard elsewhere by law.`,
  },
  {
    heading: 'Contact',
    body: `${LEGAL_CONTACT_EMAIL}`,
  },
];

export const creditsSections: LegalSection[] = [
  {
    heading: 'Bible translations',
    body: `World English Bible (WEB) and World English Bible British Edition (WEBBE) — public domain.\n\nAmerican Standard Version (ASV) — public domain.\n\nKing James Version (KJV) — CrossWire Bible Society's KJV module, public domain (outside the UK Crown copyright region). Its text, word tagging and words-of-Christ markup are all taken from that one edition (gitlab.com/crosswire-bible-society/kjv).\n\nBerean Standard Bible (BSB) — The Berean Bible texts are officially placed into the public domain (see berean.bible/licensing). We gratefully acknowledge Bible Hub / the Berean Bible. Optional interlinear / Strong’s-aligned tokens follow the same public Berean publishing sources.`,
  },
  {
    heading: 'Strong’s & study data',
    body: `Open Scriptures Strong’s Hebrew and Greek dictionaries — public domain (see openscriptures/strongs).\n\nBSB-aligned word maps and optional interlinear tokens — sourced from public Berean / BSB publishing pipelines for offline study.\n\nKJV word-level Strong's tagging — CrossWire Bible Society KJV module, public domain.`,
  },
  {
    heading: 'Cross-references',
    body: `A curated subset of popular cross-reference links (OpenBible-style votes) for selected passages — not a full third-party dump.`,
  },
  {
    heading: 'Topical study data',
    body: `Nave’s Topical Bible data via Brady Stephenson’s bible-data (github.com/BradyStephenson/bible-data), CC BY 4.0. Nave’s Topical Bible (Orville J. Nave, 1897) is public domain.\n\nTopical groupings are Nave’s own 1897 editorial index, not an algorithmic or doctrinal claim.\n\nWhere a Study note appears, it is AI-generated from that topic’s own verses and human-reviewed before shipping. It is not Scripture.`,
  },
];

export const licenseNotices: { name: string; license: string; note?: string }[] = [
  { name: 'Expo SDK & Expo modules', license: 'MIT', note: 'expo, expo-router, expo-sqlite, and related packages' },
  { name: 'React / React Native', license: 'MIT' },
  { name: 'whisper.rn', license: 'MIT', note: 'On-device Whisper bindings' },
  { name: '@sentry/react-native', license: 'MIT', note: 'Crash reporting SDK' },
  { name: 'react-native-reanimated', license: 'MIT' },
  { name: 'react-native-gesture-handler', license: 'MIT' },
  { name: '@shopify/flash-list', license: 'MIT' },
  { name: 'zustand', license: 'MIT' },
  { name: 'lucide-react-native', license: 'ISC' },
  { name: 'pocketbase (JS SDK)', license: 'MIT', note: 'Present in the codebase; cloud sync disabled this release' },
];
