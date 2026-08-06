# Attribution — Bible & lexicon data

This app bundles **read-only reference data** built at compile time. Nothing is fetched from third-party APIs at runtime.

## Translations

| Source | Use | License |
|--------|-----|---------|
| **Berean Standard Bible (BSB)** | Base English text | Public domain ([berean.bible/licensing](https://berean.bible/licensing.htm)). We gratefully acknowledge Bible Hub / the Berean Bible. |
| **BSB Interlinear + Full Strong's USJ** | Original-language surface forms, glosses, Strong's IDs, word alignment | Public domain — packaged via [BSB-publishing/bsb2usfm](https://github.com/BSB-publishing/bsb2usfm) |
| **World English Bible (WEB / WEBBE)** | Additional reading translations | Public domain |
| **American Standard Version (ASV)** | Additional reading translation | Public domain |
| **King James Version (KJV)** | Additional reading translation | Public domain (outside UK Crown restriction) |

## Lexicons

| Source | Use | License |
|--------|-----|---------|
| **Open Scriptures Strong's** (Hebrew + Greek) | Lemma, transliteration, short/full definitions keyed by Strong's number | Public domain — [openscriptures/strongs](https://github.com/openscriptures/strongs) |

## Cross-references

Curated OpenBible-style sample votes (subset) for popular passages — not a full OpenBible dump.

## Build scripts

- `npm run build:bible` — reading translations + English Strong's word map (BSB) → `assets/bible/bible.db`
- `npm run build:interlinear` — BSB interlinear tokens + lexemes → `assets/bible/interlinear.db`

Raw downloads live under `/raw` (gitignored) and are never shipped in the app binary beyond the compiled SQLite assets.

## Not included

Copyrighted modern translations (ESV, NIV, CSB, NASB text, …) and copyrighted lexicons (BDAG, HALOT, …) are **not** bundled.
