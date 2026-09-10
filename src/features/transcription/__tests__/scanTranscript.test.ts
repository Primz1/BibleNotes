import {
  scanTranscript,
  scanTranscriptWithContext,
  splitWithOffsets,
} from '../scanTranscript';
import { isAmbiguousSpan } from '../detectReferences';

describe('splitWithOffsets', () => {
  it('reports offsets that index back into the original text', () => {
    const text = 'First thing. Second thing.';
    const parts = splitWithOffsets(text);
    expect(parts).toHaveLength(2);
    for (const p of parts) {
      expect(text.slice(p.start, p.end)).toBe(p.text);
    }
  });

  it('does not split a decimal', () => {
    expect(splitWithOffsets('About 3.5 million came. Then more.')).toHaveLength(2);
  });

  it('keeps a trailing fragment with no terminator', () => {
    const parts = splitWithOffsets('Done. and then trailing');
    expect(parts[1].text.trim()).toBe('and then trailing');
  });
});

describe('spoken citations', () => {
  it('finds an explicit reference', () => {
    const hits = scanTranscript('Turn with me to John chapter 3 verse 16.');
    expect(hits[0]).toMatchObject({ bookId: 43, chapter: 3, verseStart: 16 });
  });

  it('resolves number words', () => {
    const hits = scanTranscript('Turn to John chapter three verse sixteen.');
    expect(hits[0]).toMatchObject({ chapter: 3, verseStart: 16 });
  });

  it('handles ordinal book names', () => {
    const hits = scanTranscript('Look at second Timothy chapter 3 verse 16.');
    expect(hits[0]).toMatchObject({ chapter: 3, verseStart: 16 });
  });

  it('records a char range that points at the sentence', () => {
    const text = 'Some preamble here. Turn to John chapter 3 verse 16.';
    const [hit] = scanTranscript(text);
    expect(text.slice(hit.charRange[0], hit.charRange[1])).toContain('John chapter 3');
  });
});

describe('ranges and lists', () => {
  it('parses a spoken range', () => {
    const [hit] = scanTranscript('Read Romans chapter 8 verses 1 through 4.');
    expect(hit).toMatchObject({ chapter: 8, verseStart: 1, verseEnd: 4 });
  });

  it('parses a numeric range with "to"', () => {
    const [hit] = scanTranscript('Read Romans chapter 8 verses 3 to 5.');
    expect(hit).toMatchObject({ verseStart: 3, verseEnd: 5 });
  });

  it('splits a comma list into separate references', () => {
    const hits = scanTranscript('See Romans chapter 8 verses 1, 3, and 5.');
    expect(hits.map((h) => h.verseStart)).toEqual([1, 3, 5]);
    // A list is not a range — nothing should claim verses 2 and 4.
    expect(hits.every((h) => h.verseEnd === undefined)).toBe(true);
  });

  it('handles a two-verse "and" list', () => {
    const hits = scanTranscript('Look at Romans chapter 8 verses 16 and 17.');
    expect(hits.map((h) => h.verseStart)).toEqual([16, 17]);
  });

  it('ignores a descending pair, which is prose not a list', () => {
    const hits = scanTranscript('Romans chapter 8 verses 5 and 2.');
    expect(hits.map((h) => h.verseStart)).toEqual([5]);
  });
});

describe('contextual carry-over', () => {
  it('inherits the established book for a bare verse', () => {
    const hits = scanTranscript(
      'Turn to John chapter 3 verse 16. Now look at verse 17.'
    );
    expect(hits[1]).toMatchObject({ bookId: 43, chapter: 3, verseStart: 17 });
    expect(hits[1].source).toBe('carry-over');
  });

  it('inherits for a bare chapter and moves the context with it', () => {
    const hits = scanTranscript(
      'Turn to John chapter 3 verse 16. Now chapter 4. And verse 9.'
    );
    const last = hits[hits.length - 1];
    expect(last).toMatchObject({ bookId: 43, chapter: 4, verseStart: 9 });
  });

  it('resets when a different book is named', () => {
    const hits = scanTranscript(
      'John chapter 3 verse 16. Then Romans chapter 8 verse 1. Now verse 2.'
    );
    const last = hits[hits.length - 1];
    expect(last).toMatchObject({ bookId: 45, chapter: 8, verseStart: 2 });
  });

  it('never rates an inherited reference as high', () => {
    const hits = scanTranscript('John chapter 3 verse 16. Look at verse 17.');
    expect(hits[1].confidence).not.toBe('high');
  });

  it('produces nothing from a bare verse with no book established', () => {
    expect(scanTranscript('Look at verse 17 with me.')).toEqual([]);
  });
});

describe('common-word books', () => {
  it.each([
    'I have a job to do this week.',
    'That will really make your mark on them.',
    'These are simple acts of kindness.',
    'The numbers do not lie about this.',
  ])('does not fire on %p', (line) => {
    expect(scanTranscript(line)).toEqual([]);
  });

  it('still resolves a common-word book with a real citation', () => {
    const [hit] = scanTranscript('Turn to Job chapter 38 verse 4.');
    expect(hit).toMatchObject({ bookId: 18, chapter: 38, verseStart: 4 });
  });

  it('does not let a passing mention establish carry-over', () => {
    // "acts of kindness" must not make the later bare verse into Acts 1:3.
    const hits = scanTranscript('These are acts of kindness. Now look at verse 3.');
    expect(hits).toEqual([]);
  });
});

describe('deduplication', () => {
  it('collapses the same reference preached repeatedly', () => {
    const hits = scanTranscript(
      'John chapter 3 verse 16. As John chapter 3 verse 16 says. Again John chapter 3 verse 16.'
    );
    expect(hits).toHaveLength(1);
  });

  it('keeps distinct verses of the same chapter apart', () => {
    const hits = scanTranscript('John chapter 3 verse 16. And John chapter 3 verse 17.');
    expect(hits).toHaveLength(2);
  });
});

describe('ASR homophones', () => {
  it('recovers a mangled book name', () => {
    const [hit] = scanTranscript('Paul writes in Filipinos chapter 4 verse 13.');
    expect(hit).toMatchObject({ bookId: 50, chapter: 4, verseStart: 13 });
  });

  it('handles the plural slip on Revelation', () => {
    const [hit] = scanTranscript('John saw it in Revelations chapter 21 verse 4.');
    expect(hit).toMatchObject({ bookId: 66, chapter: 21, verseStart: 4 });
  });
});

describe('threaded carry-over context', () => {
  it('reports the context left standing at the end of a scan', () => {
    const { context } = scanTranscriptWithContext('Turn to Romans chapter 5 verse 8.');
    expect(context).toEqual({ bookId: 45, chapter: 5 });
  });

  it('reports no context when no book was ever named', () => {
    expect(scanTranscriptWithContext('Good morning, everyone.').context).toBeNull();
  });

  it('carries a book across a boundary that resets the walk', () => {
    // The live-mode tripwire. Chunk scans are ~10s of speech, and the book
    // was named minutes earlier: without the context threaded in, this
    // resolves to nothing and every medium-tier detection disappears.
    const first = scanTranscriptWithContext('Open your Bibles to Romans chapter 5.');
    const second = scanTranscriptWithContext('Now look at verse 8.', first.context);

    expect(second.candidates[0]).toMatchObject({
      bookId: 45,
      chapter: 5,
      verseStart: 8,
      source: 'carry-over',
    });
  });

  it('finds nothing in that same second chunk without the context', () => {
    expect(scanTranscriptWithContext('Now look at verse 8.').candidates).toEqual([]);
  });

  it('still never rates an inherited reference as high', () => {
    const { candidates } = scanTranscriptWithContext('Look at verse 8.', {
      bookId: 45,
      chapter: 5,
    });
    expect(candidates[0].confidence).not.toBe('high');
  });

  it('lets a newly named book replace the incoming context', () => {
    const { candidates, context } = scanTranscriptWithContext(
      'Turn to John chapter 3 verse 16.',
      { bookId: 45, chapter: 5 }
    );
    expect(candidates[0]).toMatchObject({ bookId: 43, chapter: 3 });
    expect(context).toEqual({ bookId: 43, chapter: 3 });
  });

  it('moves the incoming context to a bare chapter', () => {
    const { candidates, context } = scanTranscriptWithContext('Now chapter 8. And verse 1.', {
      bookId: 45,
      chapter: 5,
    });
    expect(context).toEqual({ bookId: 45, chapter: 8 });
    expect(candidates.some((c) => c.chapter === 8 && c.verseStart === 1)).toBe(true);
  });

  it('passes the context through a chunk that names nothing', () => {
    const { context } = scanTranscriptWithContext('And that is what he means by it.', {
      bookId: 45,
      chapter: 5,
    });
    expect(context).toEqual({ bookId: 45, chapter: 5 });
  });

  it('behaves exactly like the batch entry point when given no context', () => {
    const text = 'John chapter 3 verse 16. Now look at verse 17.';
    expect(scanTranscriptWithContext(text).candidates).toEqual(scanTranscript(text));
  });
});

describe('isAmbiguousSpan', () => {
  it('flags phrases that match several verses equally well', () => {
    expect(isAmbiguousSpan('in the beginning was the word')).toBe(true);
    expect(isAmbiguousSpan('FEAR NOT for I am with you')).toBe(true);
  });

  it('passes a distinctive phrase through', () => {
    expect(isAmbiguousSpan('a soft answer turns away wrath')).toBe(false);
  });
});
