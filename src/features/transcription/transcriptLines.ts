/**
 * Split a Whisper transcript into insertable chunks.
 *
 * Whisper returns one long run of prose with no paragraphs, which is unusable
 * as a picker. Splitting on sentence ends gives units small enough to choose
 * between but large enough to be worth inserting on their own.
 */

export type TranscriptLine = {
  id: string;
  text: string;
};

/** Sentence-ish split that keeps the terminator and tolerates "Mr." etc. */
export function splitTranscript(transcript: string): TranscriptLine[] {
  const clean = (transcript ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const parts: string[] = [];
  let buf = '';
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    buf += ch;
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;

    // Swallow trailing quotes/brackets so they stay with the sentence.
    let j = i + 1;
    while (j < clean.length && /["'”’)\]]/.test(clean[j])) {
      buf += clean[j];
      j++;
    }
    const next = clean[j];
    // A terminator only ends a sentence when whitespace follows (or the string does).
    if (next !== undefined && next !== ' ') {
      i = j - 1;
      continue;
    }
    // Common abbreviations shouldn't end a sentence.
    if (/(^|\s)(mr|mrs|ms|dr|st|vs|etc|rev|jr|sr)\.$/i.test(buf.trim())) {
      i = j - 1;
      continue;
    }
    parts.push(buf.trim());
    buf = '';
    i = j - 1;
  }
  if (buf.trim()) parts.push(buf.trim());

  return parts
    .map((text, i) => ({ id: `l${i}`, text }))
    .filter((l) => l.text.length > 0);
}

/** Join selected lines back into paragraph-sized text for insertion. */
export function joinLines(lines: TranscriptLine[]): string {
  return lines
    .map((l) => l.text.trim())
    .filter(Boolean)
    .join(' ');
}
