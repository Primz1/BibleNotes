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

describe('verse separator repaired from ASR slips', () => {
  // Verbatim from a tiny.en capture: the speaker said "Romans 2 verse 19".
  const REAL_SLIP =
    "So we'll see in Romans 2 this 19 we learn about the triumphed God the one who is and is to come";

  it('recovers the verse when "verse" came back as "this"', () => {
    const hit = parseSpokenReference(REAL_SLIP);
    expect(hit).not.toBeNull();
    expect(hit?.bookId).toBe(45);
    expect(hit?.chapter).toBe(2);
    expect(hit?.verseStart).toBe(19);
    expect(hit?.label).toBe('Romans 2:19');
  });

  it('offers a repaired citation rather than asserting it', () => {
    // Medium is the whole point: high is written into the note unasked, and a
    // reading of what was probably said has not earned that.
    expect(parseSpokenReference(REAL_SLIP)?.confidence).toBe('medium');
    expect(parseSpokenReference('Romans 2 verse 19')?.confidence).toBe('high');
  });

  it('repairs the other slips whisper produces in that slot', () => {
    for (const slip of ['these', 'thus', 'vs', 'v']) {
      const hit = parseSpokenReference(`turn to Romans 2 ${slip} 19`);
      expect(hit?.label).toBe('Romans 2:19');
    }
  });

  it('repairs number words once they have been digitized', () => {
    expect(parseSpokenReference('Romans two this nineteen')?.label).toBe('Romans 2:19');
  });

  it('still rejects a repair that lands outside the book', () => {
    // Romans has 16 chapters, so 19:4 is not a place even after repair.
    expect(parseSpokenReference('romans 19 this 4')).toBeNull();
  });

  it('leaves prose alone when the slip is not between two numbers', () => {
    expect(parseSpokenReference('this is Romans and this matters')).toBeNull();
  });
});

describe('spoken forms found by the Phase 0 device run', () => {
  it('keeps the verse when a comma falls between chapter and verse', () => {
    // Device log: "We have to go to Revelation 7, verse 3 to 4" detected only
    // "Revelation 7" — the comma is a pause, not a list.
    const hit = parseSpokenReference('We have to go to Revelation 7, verse 3 to 4');
    expect(hit?.label).toBe('Revelation 7:3-4');
    expect(hit?.confidence).toBe('high');
  });

  it('still reads a comma-separated verse list', () => {
    const hit = parseSpokenReference('Revelation 7, verses 1, 3, and 5');
    expect(hit?.verses).toEqual([1, 3, 5]);
  });

  it('reads a spoken leading zero as a verse', () => {
    // "four oh seven" digitizes to "4 0 7"; verse 0 exists nowhere, so this
    // used to collapse to a bare "John 4".
    for (const said of ['John four oh seven', 'turn to John four zero seven']) {
      expect(parseSpokenReference(said)?.label).toBe('John 4:7');
    }
  });

  it('prefers the joined chapter when the book is long enough', () => {
    // "Psalm one oh one" is chapter 101, not 1:01.
    expect(parseSpokenReference('Psalm one oh one')?.label).toBe('Psalms 101');
    // Genesis has 50 chapters, so 105 is impossible and 1:5 is meant.
    expect(parseSpokenReference('Genesis one oh five')?.label).toBe('Genesis 1:5');
  });
});
