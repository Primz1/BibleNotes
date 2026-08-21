/**
 * Original-language roots behind each topic. Build-time, deterministic, no AI.
 *
 * The problem this solves is a real reader confusion. Nave's files 2 Samuel
 * 22:31 under FAITH, but the KJV word there is "trust" — and the reader has no
 * way to see that both sit on one Hebrew root. Surfacing the root, its gloss,
 * and the other English words it becomes turns an apparent mismatch into the
 * actual insight.
 *
 * ## Where the data comes from, and the seam in it
 *
 * Strong's tagging in bible.db exists **only for BSB** (31,086 verses in
 * `verse_words`); the topical layer renders KJV. Verse coordinates are shared,
 * so a topic's KJV reference is matched to the BSB row at the same
 * book/chapter/verse and the tagging read from there. That is why renderings
 * below are described as BSB renderings — claiming they are the KJV's words
 * would be false.
 *
 * The word-level alignment is also loose: `verse_words.word` for H3068 includes
 * "is", "of", "and". Any frequency list drawn from it therefore needs the
 * stopword and threshold filtering applied here, or it reads as nonsense.
 *
 * ## Why roots are chosen the way they are
 *
 * Two selection passes, because neither alone is enough — both were tried
 * against the real database first:
 *
 * 1. **Name match.** Roots whose own renderings share a stem with the topic
 *    name. Precise and never surprising: FAITH → πίστις, πιστεύω, πιστός.
 *    But it can only ever find what the reader already sees on the page.
 *
 * 2. **Concentration.** Roots occurring far more densely in this topic's
 *    verses than in Scripture at large (a lift ratio). This is what surfaces
 *    חָסָה — "refuge", "trust" — under FAITH, which is the whole point. Ranked
 *    alone it also promotes rare proper nouns (Jericho, Nathanael, Magdalene)
 *    and incidentals (leprosy) that merely cluster, so those are filtered.
 *
 * Name matches lead because they are certain; concentration fills the rest.
 */

/** Function words the loose alignment scatters across every root. */
const STOPWORDS = new Set(
  ('a an and are as at be been but by did do does for from had has have he her him his i if in is ' +
   'it its me my no not of on or our she so that the their them then there these they this those ' +
   'to us was we were what when which who whom will with you your him’s did o shall unto ye ' +
   'thou thy thee upon out up down over into than also all any been being more most such own same ' +
   'can may might must would should could shall let yet nor about after before').split(' ')
);

/** A rendering must appear this often in BSB to count as a real translation. */
const MIN_RENDERING_COUNT = 3;
/** A root must touch this many of the topic's verses to be worth showing. */
const MIN_TOPIC_VERSES = 3;
/**
 * ...and at least this share of them, for large topics.
 *
 * A flat floor of 3 verses is meaningless once a topic has thousands. JESUS,
 * THE CHRIST draws on ~1,900 verses of narrative, so a word appearing in three
 * of them is background scenery, yet its rarity elsewhere in Scripture gives it
 * a huge lift score. That is how "grainfields", "booth" and "pick" -- props
 * from the Sabbath grainfield episode -- ranked as roots of the topic.
 *
 * Topics named after a person suffer most: Jesus and Christ are proper nouns,
 * so the name-matching pass filters them out and finds no anchor at all,
 * leaving every slot to concentration.
 *
 * Capped, because the share alone overcorrects: GOD draws on 3,633 verses, and
 * demanding 18 of them threw away real roots along with the scenery.
 */
const MIN_TOPIC_VERSE_SHARE = 0.005;
const MAX_SCALED_TOPIC_VERSES = 12;
/** Concentration threshold — below this a root is just common vocabulary. */
const MIN_LIFT = 8;
/** Roots stored per topic. Enough to show the range without becoming a lexicon. */
const MAX_ROOTS = 6;
/** Below this, the evidence is too thin to be worth a UI affordance. */
const MIN_ROOTS_TO_SHOW = 2;
/** Above this share of capitalised occurrences, a rendering is a proper noun. */
const PROPER_NOUN_CAPS_RATIO = 0.8;

const normalize = (w) => String(w ?? '').toLowerCase().replace(/[^a-z]/g, '');

/** Crude but effective stem for comparing an English word to a topic name. */
function stemOf(word) {
  let w = normalize(word);
  for (const suffix of ['fulness', 'ness', 'ing', 'ed', 'es', 's']) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  return w;
}

export function createTopicRootsTable(db) {
  db.exec(`
    CREATE TABLE study_topic_roots (
      topic_id        INTEGER NOT NULL REFERENCES study_topics(id),
      ordinal         INTEGER NOT NULL,
      strongs_number  TEXT NOT NULL,
      lemma           TEXT,
      transliteration TEXT,
      language        TEXT,
      definition      TEXT,
      -- JSON array of BSB renderings, most frequent first.
      renderings      TEXT NOT NULL,
      verse_count     INTEGER NOT NULL,
      -- 'name' = matched the topic name; 'concentration' = unusually dense here.
      basis           TEXT NOT NULL,
      PRIMARY KEY (topic_id, strongs_number)
    ) WITHOUT ROWID;
    CREATE INDEX idx_topic_roots ON study_topic_roots(topic_id, ordinal);
  `);
}

/**
 * Compute and insert roots for every topic that has references.
 * `db` is the study database with bible.db attached as `bible`.
 */
export function buildTopicRoots(db, { log = () => {} } = {}) {
  const totalVerses = db
    .prepare(`SELECT COUNT(*) c FROM bible.verses WHERE translation = 'BSB'`)
    .get().c;

  // Renderings are read once for every root that survives, so cache them.
  const renderingCache = new Map();
  // `caps` counts occurrences starting with a capital. Proper nouns are
  // capitalised wherever they fall in a sentence, ordinary words only at the
  // start — so a high ratio identifies a name without needing a name list.
  // This replaced a transliteration-similarity test that missed Ἱεριχώ
  // ("hierichṓ") rendering as "Jericho": the H/J divergence defeated it.
  const renderingStmt = db.prepare(`
    SELECT LOWER(TRIM(word)) w, COUNT(*) c,
           SUM(CASE WHEN TRIM(word) GLOB '[A-Z]*' THEN 1 ELSE 0 END) caps
    FROM bible.verse_words WHERE strongs_number = ?
    GROUP BY w HAVING c >= ${MIN_RENDERING_COUNT}
    ORDER BY c DESC LIMIT 24`);

  function renderingsFor(number) {
    let cached = renderingCache.get(number);
    if (cached) return cached;
    cached = renderingStmt
      .all(number)
      .filter((r) => r.caps / r.c <= PROPER_NOUN_CAPS_RATIO)
      .map((r) => r.w)
      .filter((w) => w.length > 1 && !STOPWORDS.has(w))
      .slice(0, 6);
    renderingCache.set(number, cached);
    return cached;
  }

  // Global per-root verse counts, computed once. Inlining this as a subquery
  // made it rescan all 811k tagged words for every one of the 4,672 topics,
  // which turned a ~20s build into one that never finished.
  db.exec(`
    CREATE TEMP TABLE root_global AS
      SELECT strongs_number AS num, COUNT(DISTINCT verse_id) AS n
      FROM bible.verse_words GROUP BY strongs_number;
    CREATE INDEX temp.idx_root_global ON root_global(num);
  `);

  const candidateStmt = db.prepare(`
    WITH topic_verses AS (
      SELECT DISTINCT v.id AS vid
      FROM study_topic_refs r
      JOIN bible.verses v
        ON v.translation = 'BSB' AND v.book_id = r.book_id
       AND v.chapter = r.chapter AND v.verse = r.verse_start
      WHERE r.topic_id = ? AND r.is_whole_chapter = 0
    ),
    in_topic AS (
      SELECT vw.strongs_number AS num, COUNT(DISTINCT vw.verse_id) AS n
      FROM bible.verse_words vw
      JOIN topic_verses tv ON tv.vid = vw.verse_id
      GROUP BY vw.strongs_number
      HAVING n >= MAX(
        ${MIN_TOPIC_VERSES},
        MIN(
          ${MAX_SCALED_TOPIC_VERSES},
          CAST((SELECT COUNT(*) FROM topic_verses) * ${MIN_TOPIC_VERSE_SHARE} AS INTEGER)
        )
      )
    )
    SELECT i.num, i.n AS topicN, st.lemma, st.transliteration, st.language, st.definition,
           (CAST(i.n AS REAL) / (SELECT COUNT(*) FROM topic_verses))
             / (CAST(g.n AS REAL) / ?) AS lift
    FROM in_topic i
    JOIN root_global g ON g.num = i.num
    JOIN bible.strongs st ON st.number = i.num
    ORDER BY lift DESC
    LIMIT 60`);

  const insert = db.prepare(`
    INSERT OR IGNORE INTO study_topic_roots
      (topic_id, ordinal, strongs_number, lemma, transliteration, language,
       definition, renderings, verse_count, basis)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);

  const topics = db
    .prepare(`SELECT id, name FROM study_topics WHERE ref_count > 0 ORDER BY id`)
    .all();

  let topicsWithRoots = 0;
  let rootRows = 0;

  const run = db.transaction(() => {
    for (const topic of topics) {
      // Topic names are printed forms — "GRACE OF GOD", "JESUS, THE CHRIST".
      // Compare on the significant words only.
      const nameStems = new Set(
        topic.name
          .split(/[^A-Za-z]+/)
          .map(stemOf)
          .filter((w) => w.length > 2 && !STOPWORDS.has(w))
      );

      const named = [];
      const dense = [];

      for (const row of candidateStmt.all(topic.id, totalVerses)) {
        const renderings = renderingsFor(row.num);
        // No confident renderings means nothing useful can be said about how
        // this root reaches English, so it is not worth a row.
        if (!renderings.length) continue;

        const matchesName = renderings.some((r) => {
          const stem = stemOf(r);
          for (const ns of nameStems) {
            if (stem === ns || stem.startsWith(ns) || ns.startsWith(stem)) return true;
          }
          return false;
        });

        const entry = { ...row, renderings };
        if (matchesName) named.push(entry);
        else if (row.lift >= MIN_LIFT) dense.push(entry);
      }

      // Name matches first (certain), then the densest of the rest (revealing).
      named.sort((a, b) => b.topicN - a.topicN);
      const chosen = [...named, ...dense].slice(0, MAX_ROOTS);
      // One lone survivor is not a pattern, it is a coincidence. Very large
      // topics starve here -- their own identifying words (YHWH, Elohim, Jesus)
      // are proper nouns and get filtered, while ordinary theological vocabulary
      // is too common to clear the lift threshold -- so whatever single root
      // scrapes through tends to be noise. JESUS, THE CHRIST was left with
      // G1427 (dodeka, "twelve"), which tells a reader nothing.
      if (chosen.length < MIN_ROOTS_TO_SHOW) continue;

      topicsWithRoots++;
      chosen.forEach((r, i) => {
        insert.run(
          topic.id,
          i,
          r.num,
          r.lemma ?? null,
          r.transliteration ?? null,
          r.language ?? null,
          // Strong's definitions run long and start with a space.
          (r.definition ?? '').trim().slice(0, 240) || null,
          JSON.stringify(r.renderings),
          r.topicN,
          named.includes(r) ? 'name' : 'concentration'
        );
        rootRows++;
      });
    }
  });

  run();
  db.exec('DROP TABLE IF EXISTS root_global');
  log(`topic roots: ${rootRows} rows across ${topicsWithRoots} topics`);
  return { topicsWithRoots, rootRows };
}
