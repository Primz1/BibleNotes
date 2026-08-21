import type { TopicRoot } from '@/src/database/study/queries';

/**
 * Marks the words in a verse that carry the topic's sense.
 *
 * Nave's files 2 Samuel 22:31 under FAITH, but the KJV word there is "trust".
 * Emphasising it is what connects the reference to the topic without the
 * reader having to guess. The words worth emphasising therefore come from two
 * places: the topic name itself, and the English renderings of the roots found
 * in its verses — which is where "trust", "refuge" and "believe" enter.
 *
 * ## This is a text match, not a tagged one
 *
 * Strong's tagging in bible.db covers BSB only, while these verses are KJV, so
 * there is no authoritative "this KJV word carries this root" link to follow.
 * Matching on stems is an approximation. It is deliberately biased toward
 * missing a word rather than emphasising a wrong one: emphasis that lands on
 * an unrelated word actively misleads a reader studying Scripture, whereas a
 * missed word merely fails to help.
 */

/** Words too common to be meaningful, and too common to emphasise. */
const SKIP = new Set([
  'the', 'and', 'of', 'to', 'in', 'is', 'that', 'for', 'with', 'his', 'he', 'was', 'it',
  'thou', 'thy', 'thee', 'ye', 'unto', 'shall', 'lord', 'god', 'be', 'not', 'they', 'them',
  'all', 'him', 'from', 'their', 'have', 'are', 'but', 'my', 'me', 'as', 'this', 'will',
  'a', 'an', 'on', 'at', 'by', 'or', 'you', 'your', 'we', 'us', 'i', 'so', 'up', 'out',
]);

/** Shortest stem worth matching — below this, matches are mostly accidental. */
const MIN_STEM = 4;

/** Reduce an English word to a comparable core. Mirrors the build-side stemmer. */
export function stemWord(word: string): string {
  let w = word.toLowerCase().replace(/[^a-z]/g, '');
  for (const suffix of ['fulness', 'ness', 'eth', 'est', 'ing', 'ed', 'es', 's']) {
    if (w.length > suffix.length + 2 && w.endsWith(suffix)) {
      w = w.slice(0, -suffix.length);
      break;
    }
  }
  return w;
}

/**
 * The set of stems worth emphasising for a topic.
 *
 * Exported separately from the splitter so it can be computed once per topic
 * rather than once per verse — a topic like GOD renders thousands of rows.
 */
export function emphasisStems(topicName: string, roots: TopicRoot[]): Set<string> {
  const stems = new Set<string>();

  const add = (word: string) => {
    const stem = stemWord(word);
    if (stem.length >= MIN_STEM && !SKIP.has(stem)) stems.add(stem);
  };

  // "JESUS, THE CHRIST" and "GRACE OF GOD" are printed forms; take the words.
  for (const word of topicName.split(/[^A-Za-z]+/)) add(word);
  for (const root of roots) for (const rendering of root.renderings) add(rendering);

  return stems;
}

export type EmphasisSegment = { text: string; emphasis: boolean };

/**
 * Split verse text into emphasised and plain runs.
 *
 * Returns segments rather than elements so the caller owns styling, and so the
 * matching itself can be tested without rendering anything.
 */
export function splitEmphasis(text: string, stems: Set<string>): EmphasisSegment[] {
  if (!stems.size || !text) return [{ text, emphasis: false }];

  // Split on word boundaries, keeping separators so the verse reassembles
  // exactly — punctuation and spacing included.
  const tokens = text.split(/([A-Za-z]+)/);
  const segments: EmphasisSegment[] = [];

  for (const token of tokens) {
    if (!token) continue;
    const isWord = /^[A-Za-z]+$/.test(token);
    const stem = isWord ? stemWord(token) : '';
    const emphasis =
      isWord &&
      stem.length >= MIN_STEM &&
      // Prefix either way: "faith" matches "faithfulness", and "believed"
      // stems to "believ" which a stored "believe" stem should still catch.
      [...stems].some((s) => stem === s || stem.startsWith(s) || s.startsWith(stem));

    const last = segments[segments.length - 1];
    if (last && last.emphasis === emphasis) last.text += token;
    else segments.push({ text: token, emphasis });
  }

  return segments.length ? segments : [{ text, emphasis: false }];
}
