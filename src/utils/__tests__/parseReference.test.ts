import { detectReferenceInText, parseReference } from '../parseReference';

describe('parseReference', () => {
  const cases: {
    input: string;
    expected: { bookId: number; chapter: number; verseStart: number; verseEnd?: number } | null;
  }[] = [
    { input: 'John 3:16', expected: { bookId: 43, chapter: 3, verseStart: 16 } },
    { input: 'john 3:16', expected: { bookId: 43, chapter: 3, verseStart: 16 } },
    { input: '1 Cor 13:4-7', expected: { bookId: 46, chapter: 13, verseStart: 4, verseEnd: 7 } },
    { input: 'I Corinthians 13:4-7', expected: { bookId: 46, chapter: 13, verseStart: 4, verseEnd: 7 } },
    { input: 'Rom 8:28', expected: { bookId: 45, chapter: 8, verseStart: 28 } },
    { input: 'Hebrews 11:1', expected: { bookId: 58, chapter: 11, verseStart: 1 } },
    { input: 'jn 3:16', expected: { bookId: 43, chapter: 3, verseStart: 16 } },
    { input: 'jh 3:16', expected: { bookId: 43, chapter: 3, verseStart: 16 } },
    { input: 'John3:16', expected: { bookId: 43, chapter: 3, verseStart: 16 } },
    { input: '1cor13:4-7', expected: { bookId: 46, chapter: 13, verseStart: 4, verseEnd: 7 } },
    { input: 'rom 8 28', expected: { bookId: 45, chapter: 8, verseStart: 28 } },
    { input: 'Ps23', expected: { bookId: 19, chapter: 23, verseStart: 1 } },
    { input: 'Psalm 23', expected: { bookId: 19, chapter: 23, verseStart: 1 } },
    { input: '2 Timothy 1:7', expected: { bookId: 55, chapter: 1, verseStart: 7 } },
    { input: 'Song of Solomon 2:1', expected: { bookId: 22, chapter: 2, verseStart: 1 } },
  ];

  it.each(cases)('parses "$input"', ({ input, expected }) => {
    const result = parseReference(input);
    if (!expected) {
      expect(result).toBeNull();
      return;
    }
    expect(result).not.toBeNull();
    expect(result?.bookId).toBe(expected.bookId);
    expect(result?.chapter).toBe(expected.chapter);
    expect(result?.verseStart).toBe(expected.verseStart);
    expect(result?.verseEnd).toBe(expected.verseEnd);
  });

  describe('rejects malformed or out-of-range input', () => {
    const malformed = [
      '',
      '   ',
      'not a reference',
      'John',
      'Chapter 3',
      '3:16',
      'John 0:16',
      'John 3:0',
      'John 3:16-5', // end before start
      'Xyzzy 3:16', // unresolvable book
    ];

    it.each(malformed)('returns null for "%s"', (input) => {
      expect(parseReference(input)).toBeNull();
    });

    it('rejects a chapter beyond the book bounds (Romans 17, only 16 chapters)', () => {
      expect(parseReference('Romans 17:1')).toBeNull();
      expect(parseReference('Romans 17')).toBeNull();
    });

    it('rejects a chapter beyond bounds for a single-chapter book (Jude 2)', () => {
      expect(parseReference('Jude 2:1')).toBeNull();
    });

    it('accepts the last valid chapter of a book (Jude 1)', () => {
      const result = parseReference('Jude 1:1');
      expect(result?.bookId).toBe(65);
      expect(result?.chapter).toBe(1);
    });
  });
});

describe('detectReferenceInText', () => {
  it('finds a reference embedded in a sentence', () => {
    const hit = detectReferenceInText('As it says in John 3:16, for God so loved the world.');
    expect(hit?.bookId).toBe(43);
    expect(hit?.chapter).toBe(3);
    expect(hit?.verseStart).toBe(16);
  });

  it('returns the last reference when multiple appear', () => {
    const hit = detectReferenceInText('Compare Romans 8:28 with Philippians 4:13 today.');
    expect(hit?.bookId).toBe(50);
    expect(hit?.chapter).toBe(4);
    expect(hit?.verseStart).toBe(13);
  });

  it('returns null when there is no reference-like text', () => {
    expect(detectReferenceInText('Just some notes about the sermon today.')).toBeNull();
  });

  it('does not surface an out-of-range chapter embedded in text', () => {
    expect(detectReferenceInText('See Romans 17:1 for more.')).toBeNull();
  });
});
