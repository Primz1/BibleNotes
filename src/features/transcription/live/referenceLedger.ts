import type { DetectedReference } from '@/src/features/transcription/detectReferences';

/**
 * Session-scoped record of what has already been detected.
 *
 * Both existing dedup layers are per-call: `scanTranscript` holds a `seen` set
 * for the duration of one call, and `detectReferences` holds another. In batch
 * mode one call covers the whole sermon, so a verse preached three times
 * inserts once. Chunk scans reset both every eight seconds, so without a
 * session-scoped ledger live mode emits duplicate ribbons that batch mode
 * never produces — including one per chunk for anything said across an
 * overlap.
 *
 * Repeats are counted rather than discarded outright, because whether a verse
 * returned to twenty-five minutes later should ribbon a second time is an open
 * product question (spec §11b). Counting them now means Phase 0 reports how
 * often it actually happens instead of guessing.
 */

export type LedgerEntry = {
  key: string;
  reference: DetectedReference;
  firstChunkIndex: number;
  firstAtMs: number;
  /** Times seen again after the first. */
  repeats: number;
  lastChunkIndex: number;
};

export type AdmitResult =
  | { admitted: true; entry: LedgerEntry }
  | { admitted: false; reason: 'duplicate'; entry: LedgerEntry };

export function referenceKey(ref: {
  bookId: number;
  chapter: number;
  verseStart: number;
  verseEnd?: number;
}): string {
  return `${ref.bookId}:${ref.chapter}:${ref.verseStart}:${ref.verseEnd ?? ''}`;
}

export class ReferenceLedger {
  private readonly entries = new Map<string, LedgerEntry>();

  /**
   * Offer a detection. First sighting is admitted; anything already known is
   * refused and counted against the entry that beat it.
   */
  admit(reference: DetectedReference, chunkIndex: number, atMs: number): AdmitResult {
    const key = referenceKey(reference);
    const existing = this.entries.get(key);
    if (existing) {
      existing.repeats++;
      existing.lastChunkIndex = chunkIndex;
      return { admitted: false, reason: 'duplicate', entry: existing };
    }
    const entry: LedgerEntry = {
      key,
      reference,
      firstChunkIndex: chunkIndex,
      firstAtMs: atMs,
      repeats: 0,
      lastChunkIndex: chunkIndex,
    };
    this.entries.set(key, entry);
    return { admitted: true, entry };
  }

  has(reference: Parameters<typeof referenceKey>[0]): boolean {
    return this.entries.has(referenceKey(reference));
  }

  /** In first-detection order. */
  all(): LedgerEntry[] {
    return [...this.entries.values()];
  }

  get size(): number {
    return this.entries.size;
  }

  /** Total repeat sightings across every entry — a Phase 0 metric. */
  get repeatCount(): number {
    let n = 0;
    for (const e of this.entries.values()) n += e.repeats;
    return n;
  }

  clear(): void {
    this.entries.clear();
  }
}
