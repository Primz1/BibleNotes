import {
  extractSpokenReferences,
  parseSpokenReference,
  wordsToNumber,
} from '../parseSpokenReference';

describe('wordsToNumber', () => {
  const cases: [string, number | null][] = [
    ['sixteen', 16],
    ['twenty eight', 28],
    ['twenty-eight', 28],
    ['one hundred nineteen', 119],
    ['thirteen', 13],
    ['zero', 0],
    ['not a number', null],
    ['', null],
    ['two hundred', null], // 200 exceeds the documented 176 verse-number cap
  ];

  it.each(cases)('wordsToNumber(%j) -> %j', (input, expected) => {
    expect(wordsToNumber(input)).toBe(expected);
  });
});

describe('parseSpokenReference', () => {
  it('parses "John chapter three verse sixteen"', () => {
    const hit = parseSpokenReference('John chapter three verse sixteen');
    expect(hit?.bookId).toBe(43);
    expect(hit?.chapter).toBe(3);
    expect(hit?.verseStart).toBe(16);
    expect(hit?.confidence).toBe('high');
  });

  it('parses "first Corinthians thirteen four through seven"', () => {
    const hit = parseSpokenReference('first Corinthians thirteen four through seven');
    expect(hit?.bookId).toBe(46);
    expect(hit?.chapter).toBe(13);
    expect(hit?.verseStart).toBe(4);
    expect(hit?.verseEnd).toBe(7);
  });

  it('parses "Romans eight twenty-eight"', () => {
    const hit = parseSpokenReference('Romans eight twenty-eight');
    expect(hit?.bookId).toBe(45);
    expect(hit?.chapter).toBe(8);
    expect(hit?.verseStart).toBe(28);
  });

  it('parses a chapter-only citation as low confidence', () => {
    const hit = parseSpokenReference('turn to Romans chapter eight');
    expect(hit?.bookId).toBe(45);
    expect(hit?.chapter).toBe(8);
    expect(hit?.verseStart).toBe(1);
    expect(hit?.confidence).toBe('medium');
  });

  it('resolves ordinal book aliases ("second Timothy")', () => {
    const hit = parseSpokenReference('second Timothy chapter one verse seven');
    expect(hit?.bookId).toBe(55);
    expect(hit?.chapter).toBe(1);
    expect(hit?.verseStart).toBe(7);
  });

  it('resolves "Psalm" / "Psalms" alias', () => {
    const hit = parseSpokenReference('Psalm one hundred nineteen verse eleven');
    expect(hit?.bookId).toBe(19);
    expect(hit?.chapter).toBe(119);
    expect(hit?.verseStart).toBe(11);
  });

  describe('rejects malformed or out-of-range input', () => {
    const malformed = [
      '',
      '   ',
      'just some random words with no citation',
      'chapter three verse sixteen', // no book
    ];

    it.each(malformed)('returns null for "%s"', (input) => {
      expect(parseSpokenReference(input)).toBeNull();
    });

    it('rejects a chapter beyond the book bounds ("Romans chapter twenty")', () => {
      expect(parseSpokenReference('Romans chapter twenty')).toBeNull();
    });

    it('rejects a chapter beyond bounds for a single-chapter book ("Jude chapter two")', () => {
      expect(parseSpokenReference('Jude chapter two verse one')).toBeNull();
    });
  });
});

describe('extractSpokenReferences', () => {
  it('finds multiple distinct citations in a transcript', () => {
    const transcript =
      'Turn with me to John chapter three verse sixteen. ' +
      'And also remember Romans eight twenty-eight, God works all things for good.';
    const hits = extractSpokenReferences(transcript);
    const keys = hits.map((h) => `${h.bookId}:${h.chapter}:${h.verseStart}`);
    expect(keys).toContain('43:3:16');
    expect(keys).toContain('45:8:28');
  });

  it('dedupes the same citation repeated in overlapping windows', () => {
    const transcript = 'John chapter three verse sixteen. John chapter three verse sixteen.';
    const hits = extractSpokenReferences(transcript);
    const matching = hits.filter((h) => h.bookId === 43 && h.chapter === 3 && h.verseStart === 16);
    expect(matching.length).toBe(1);
  });

  it('returns an empty array for a transcript with no citations', () => {
    expect(extractSpokenReferences('Good morning everyone, thanks for joining us today.')).toEqual(
      []
    );
  });

  it('returns an empty array for empty input', () => {
    expect(extractSpokenReferences('')).toEqual([]);
  });
});
