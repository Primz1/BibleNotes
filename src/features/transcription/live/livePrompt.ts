/**
 * Prompt construction for live windows.
 *
 * Whisper's prompt is not an instruction — it is prior text that shifts the
 * decoder's next-token probabilities. Two jobs share it:
 *
 * 1. Vocabulary bias for the first window (and cold starts): name the books
 *    that `tiny.en` garbled into "Fesamo True Vessan", and show citation shapes.
 * 2. Continuity across windows: feed the previous window's tail so a book
 *    named mid-window is still in the decoder's head for the next one.
 *
 * Rolling text carries a hallucination-loop risk (a bad window reinforces the
 * next). Phase 0 reports which mode ran; keep or drop from evidence.
 */

/** Full static bias — used when there is no prior window yet. */
export const LIVE_WHISPER_PROMPT =
  'A Christian sermon quoting Scripture. Turn with me to First Samuel chapter 2 verse 1. ' +
  'Look at Philippians 4:13, Ephesians 2:8, Revelation 7:3-4, and Psalm 23. ' +
  'Also Second Timothy, First Corinthians, Thessalonians, Colossians, Deuteronomy, ' +
  'Ecclesiastes, Nehemiah, Habakkuk, Zechariah, Hebrews, James, Jude.';

/**
 * Short seed kept alongside a rolling tail so proper nouns do not fall out of
 * the prompt once continuity text takes over. Deliberately shorter than the
 * full static prompt — whisper truncates near 224 tokens.
 */
export const LIVE_WHISPER_SEED =
  'Scripture: First Samuel, Philippians, Ephesians, Revelation, Second Timothy, First Corinthians.';

/** Words of prior transcript kept for continuity. */
export const ROLLING_PROMPT_WORDS = 40;

export type LivePromptMode = 'static' | 'rolling';

/**
 * Build the prompt for one live window.
 *
 * `rolling` uses the previous window's text (capped) plus the short seed.
 * `static` always uses the full vocabulary prompt — useful as an A/B control
 * when measuring whether rolling helps or hurts.
 */
export function buildLivePrompt(
  mode: LivePromptMode,
  previousText = ''
): string {
  if (mode === 'static') return LIVE_WHISPER_PROMPT;

  const words = previousText.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return LIVE_WHISPER_PROMPT;

  const tail = words.slice(-ROLLING_PROMPT_WORDS).join(' ');
  return `${LIVE_WHISPER_SEED} ${tail}`;
}
