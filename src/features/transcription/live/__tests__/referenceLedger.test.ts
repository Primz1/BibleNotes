import type { DetectedReference } from '@/src/features/transcription/detectReferences';
import { ReferenceLedger, referenceKey } from '../referenceLedger';

function ref(over: Partial<DetectedReference> = {}): DetectedReference {
  return {
    id: 'x',
    bookId: 43,
    chapter: 3,
    verseStart: 16,
    label: 'John 3:16',
    preview: 'For God so loved…',
    tier: 'high',
    source: 'spoken-citation',
    charRange: [0, 10],
    ...over,
  };
}

describe('referenceKey', () => {
  it('separates a range from a single verse', () => {
    expect(referenceKey({ bookId: 43, chapter: 3, verseStart: 16 })).not.toBe(
      referenceKey({ bookId: 43, chapter: 3, verseStart: 16, verseEnd: 17 })
    );
  });
});

describe('ReferenceLedger', () => {
  it('admits a first sighting', () => {
    const ledger = new ReferenceLedger();
    const result = ledger.admit(ref(), 0, 1000);
    expect(result.admitted).toBe(true);
    expect(ledger.size).toBe(1);
  });

  it('refuses the same reference from a later chunk', () => {
    // The 2s overlap means consecutive windows share audio, so an unguarded
    // live mode ribbons the same verse twice for one mention.
    const ledger = new ReferenceLedger();
    ledger.admit(ref(), 0, 1000);
    const again = ledger.admit(ref(), 1, 9000);
    expect(again.admitted).toBe(false);
    expect(ledger.size).toBe(1);
  });

  it('matches batch dedup across the whole session, not just the overlap', () => {
    // Batch scans the sermon in one call and inserts a repeated verse once.
    const ledger = new ReferenceLedger();
    ledger.admit(ref(), 0, 1_000);
    const muchLater = ledger.admit(ref(), 240, 1_800_000);
    expect(muchLater.admitted).toBe(false);
  });

  it('counts repeats against the entry that beat them', () => {
    const ledger = new ReferenceLedger();
    ledger.admit(ref(), 0, 1000);
    ledger.admit(ref(), 5, 40_000);
    ledger.admit(ref(), 9, 80_000);
    const [entry] = ledger.all();
    expect(entry.repeats).toBe(2);
    expect(entry.firstChunkIndex).toBe(0);
    expect(entry.lastChunkIndex).toBe(9);
    expect(ledger.repeatCount).toBe(2);
  });

  it('keeps distinct verses apart', () => {
    const ledger = new ReferenceLedger();
    ledger.admit(ref({ verseStart: 16 }), 0, 0);
    ledger.admit(ref({ verseStart: 17 }), 0, 0);
    expect(ledger.size).toBe(2);
  });

  it('treats the same verse in a different book as distinct', () => {
    const ledger = new ReferenceLedger();
    ledger.admit(ref({ bookId: 43 }), 0, 0);
    ledger.admit(ref({ bookId: 45 }), 0, 0);
    expect(ledger.size).toBe(2);
  });

  it('reports membership without admitting', () => {
    const ledger = new ReferenceLedger();
    expect(ledger.has({ bookId: 43, chapter: 3, verseStart: 16 })).toBe(false);
    ledger.admit(ref(), 0, 0);
    expect(ledger.has({ bookId: 43, chapter: 3, verseStart: 16 })).toBe(true);
  });
});
