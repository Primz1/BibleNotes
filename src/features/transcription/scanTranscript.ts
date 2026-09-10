import { isCommonWordBook } from '@/src/utils/asrHomophones';
import { formatReference, getBookById } from '@/src/utils/bookNames';
import { parseSpokenReference } from '@/src/utils/parseSpokenReference';

/**
 * Pure transcript scan: spoken citations plus contextual carry-over.
 *
 * Deliberately free of any database access so the hard part — sentence
 * walking, carry-over, char offsets, deduplication — can be tested without a
 * bible.db. Validation against real verse bounds happens one layer up, in
 * `detectReferences`.
 */

export type CandidateSource = 'spoken-citation' | 'carry-over';

export type RawCandidate = {
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
  label: string;
  /** Confidence before the reference has been checked against bible.db. */
  confidence: 'high' | 'medium' | 'low';
  source: CandidateSource;
  /** [start, end) offsets into the original transcript. */
  charRange: [number, number];
};

type Sentence = { text: string; start: number; end: number };

/**
 * Book and chapter still in force at the end of a scan.
 *
 * Only ever produced from a mention the scan already judged trustworthy, so a
 * caller threading it into the next scan is not re-deciding anything — it is
 * carrying forward a decision this module already made.
 */
export type CarryOverContext = {
  bookId: number;
  chapter: number;
};

export type ScanResult = {
  candidates: RawCandidate[];
  /** Feed into the next call to continue the walk across a boundary. */
  context: CarryOverContext | null;
};

/**
 * Split on sentence ends while keeping offsets into the original string.
 *
 * Offsets are the point of this: the preview highlights detected references
 * in the transcript exactly as spoken, so it cannot work from a
 * whitespace-collapsed copy.
 */
export function splitWithOffsets(transcript: string): Sentence[] {
  const out: Sentence[] = [];
  let start = 0;

  for (let i = 0; i < transcript.length; i++) {
    const ch = transcript[i];
    if (ch !== '.' && ch !== '!' && ch !== '?' && ch !== '\n') continue;
    // Only break when whitespace (or the end) follows, so "3.5" stays whole.
    const next = transcript[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    const text = transcript.slice(start, i + 1);
    if (text.trim()) out.push({ text, start, end: i + 1 });
    start = i + 1;
  }

  const tail = transcript.slice(start);
  if (tail.trim()) out.push({ text: tail, start, end: transcript.length });
  return out;
}

/** "verse 12" / "verses 3 to 5" / "chapter 4" with no book named. */
const BARE_VERSE = /\bverses?\s+(\d+)(?:\s*(?:through|to|-)\s*(\d+))?/i;
const BARE_CHAPTER = /\bchapter\s+(\d+)/i;

function refKey(c: { bookId: number; chapter: number; verseStart: number; verseEnd?: number }) {
  return `${c.bookId}:${c.chapter}:${c.verseStart}:${c.verseEnd ?? ''}`;
}

/**
 * Walk a transcript and collect reference candidates.
 *
 * Carry-over is the reason this is a sequential walk rather than a set of
 * independent window matches: preachers name a book once and then say "verse
 * twelve" for the next ten minutes.
 */
export function scanTranscript(transcript: string): RawCandidate[] {
  return scanTranscriptWithContext(transcript).candidates;
}

/**
 * The same walk, with the carry-over context threaded in and out.
 *
 * Live mode scans ~10 seconds of speech at a time, and `ctxBook`/`ctxChapter`
 * are per-call locals: without seeding them, a chunk scan resets the context
 * every eight seconds and the whole carry-over path — every medium-tier
 * detection in the app — silently never fires. The book was named eight
 * minutes and sixty chunks ago; carrying trailing *words* forward cannot
 * restore it, only carrying the state can.
 *
 * Batch mode calls `scanTranscript` above and is unaffected: with no incoming
 * context this behaves exactly as it did before the parameter existed.
 *
 * `charRange` offsets are relative to `transcript` as passed, so a caller that
 * prepends boundary context is responsible for rebasing them.
 */
export function scanTranscriptWithContext(
  transcript: string,
  incoming: CarryOverContext | null = null
): ScanResult {
  const sentences = splitWithOffsets(transcript);
  const out: RawCandidate[] = [];
  const seen = new Set<string>();

  /** Book and chapter most recently named outright. */
  let ctxBook: number | null = incoming?.bookId ?? null;
  let ctxChapter: number | null = incoming?.chapter ?? null;

  const push = (c: RawCandidate) => {
    // The same reference preached three times inserts once.
    const key = refKey(c);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(c);
  };

  for (const sentence of sentences) {
    const hit = parseSpokenReference(sentence.text);

    if (hit) {
      const meta = getBookById(hit.bookId);
      // A common-word book may never *establish* context from a passing
      // mention — otherwise "acts of kindness" hijacks every later "verse 3".
      const trustworthy = meta ? !isCommonWordBook(meta.name) || hit.confidence === 'high' : false;
      if (trustworthy) {
        ctxBook = hit.bookId;
        ctxChapter = hit.chapter;
      }

      // A spoken list becomes one candidate per verse; they aren't contiguous
      // so a single range would silently include verses never mentioned.
      const verses = hit.verses ?? [hit.verseStart];
      for (const verse of verses) {
        push({
          bookId: hit.bookId,
          chapter: hit.chapter,
          verseStart: verse,
          verseEnd: hit.verses ? undefined : hit.verseEnd,
          label: hit.verses
            ? formatReference(hit.bookId, hit.chapter, verse)
            : hit.label,
          confidence: hit.confidence,
          source: 'spoken-citation',
          charRange: [sentence.start, sentence.end],
        });
      }
      continue;
    }

    if (ctxBook == null) continue;

    // No book named here — inherit the one already established.
    const verseMatch = sentence.text.match(BARE_VERSE);
    if (verseMatch && ctxChapter != null) {
      const verseStart = Number(verseMatch[1]);
      const verseEnd = verseMatch[2] ? Number(verseMatch[2]) : undefined;
      push({
        bookId: ctxBook,
        chapter: ctxChapter,
        verseStart,
        verseEnd,
        label: formatReference(ctxBook, ctxChapter, verseStart, verseEnd),
        // Inherited, so never better than medium: the speaker may have moved
        // on without saying so.
        confidence: 'medium',
        source: 'carry-over',
        charRange: [sentence.start, sentence.end],
      });
      continue;
    }

    const chapterMatch = sentence.text.match(BARE_CHAPTER);
    if (chapterMatch) {
      const chapter = Number(chapterMatch[1]);
      const meta = getBookById(ctxBook);
      if (meta && chapter <= meta.chapterCount) {
        ctxChapter = chapter;
        push({
          bookId: ctxBook,
          chapter,
          verseStart: 1,
          label: formatReference(ctxBook, chapter, 1).replace(/:1$/, ''),
          confidence: 'medium',
          source: 'carry-over',
          charRange: [sentence.start, sentence.end],
        });
      }
    }
  }

  return {
    candidates: out,
    context:
      ctxBook != null && ctxChapter != null
        ? { bookId: ctxBook, chapter: ctxChapter }
        : null,
  };
}
