import {
  findReferenceNearCaret,
  parseReference,
  scanReferenceRanges,
} from '../parseReference';

/** The span the scanner reported, lifted back out of the source text. */
function spanText(text: string, hit: { start: number; end: number }): string {
  return text.slice(hit.start, hit.end);
}

describe('parseReference — "v" as a verse separator', () => {
  // Straight off the sermon note: references get typed glued and lowercase.
  it.each([
    ['ps18v2', 'Psalms 18:2'],
    ['john1v4', 'John 1:4'],
    ['john 3 v 16', 'John 3:16'],
    ['matt7vs24', 'Matthew 7:24'],
    ['1sam30v8', '1 Samuel 30:8'],
  ])('parses %s', (input, label) => {
    expect(parseReference(input)?.label).toBe(label);
  });

  it('still parses the colon forms it always did', () => {
    expect(parseReference('1sam30:8')?.label).toBe('1 Samuel 30:8');
    expect(parseReference('matt7:24-25')?.label).toBe('Matthew 7:24-25');
    expect(parseReference('1sam22:1-2')?.label).toBe('1 Samuel 22:1-2');
  });

  it('does not treat a lone v as a separator without numbers either side', () => {
    expect(parseReference('v 16')).toBeNull();
  });
});

describe('scanReferenceRanges', () => {
  it('reports the span of a reference at the end of a sentence', () => {
    const text = 'Seek God before you act 1sam30:8';
    const hits = scanReferenceRanges(text);

    expect(hits).toHaveLength(1);
    expect(spanText(text, hits[0])).toBe('1sam30:8');
    expect(hits[0].ref.label).toBe('1 Samuel 30:8');
  });

  it('does not swallow the ordinary words in front of the reference', () => {
    // The scanner is greedy about book-name words; "act" must not end up
    // inside the marked span or the wrong text gets tinted.
    const text = 'Hide in the rock ps18v2';
    const hits = scanReferenceRanges(text);

    expect(spanText(text, hits[0])).toBe('ps18v2');
  });

  it('finds several references on one line', () => {
    const text = 'Hide in the rock ps18v2, matt7:24-25';
    const hits = scanReferenceRanges(text);

    expect(hits.map((h) => spanText(text, h))).toEqual(['ps18v2', 'matt7:24-25']);
    expect(hits.map((h) => h.ref.label)).toEqual(['Psalms 18:2', 'Matthew 7:24-25']);
  });

  it('reports a reference mid-sentence, not just at the end', () => {
    const text = 'turn your pressure into purpose 1sam22:1-2 and rest';
    const hits = scanReferenceRanges(text);

    expect(spanText(text, hits[0])).toBe('1sam22:1-2');
  });

  it('returns nothing for a line with no reference', () => {
    expect(scanReferenceRanges('Keep honoring God')).toEqual([]);
  });

  it('ignores a word that only looks like a book', () => {
    expect(scanReferenceRanges('Jshdu')).toEqual([]);
  });
});

describe('findReferenceNearCaret', () => {
  const text = 'Hide in the rock ps18v2, matt7:24-25';

  it('picks the reference the caret sits just after', () => {
    // Caret parked at the end of "ps18v2" — pressing the verse button there
    // must mark that one, not the later reference on the same line.
    const caret = text.indexOf('ps18v2') + 'ps18v2'.length;
    expect(findReferenceNearCaret(text, caret)?.ref.label).toBe('Psalms 18:2');
  });

  it('picks the reference the caret sits inside', () => {
    const caret = text.indexOf('matt7:24-25') + 3;
    expect(findReferenceNearCaret(text, caret)?.ref.label).toBe('Matthew 7:24-25');
  });

  it('picks the last reference when the caret is at the end of the line', () => {
    expect(findReferenceNearCaret(text, text.length)?.ref.label).toBe('Matthew 7:24-25');
  });

  it('falls back to the first reference when the caret is before them all', () => {
    expect(findReferenceNearCaret(text, 0)?.ref.label).toBe('Psalms 18:2');
  });

  it('returns null when the line holds no reference at all', () => {
    expect(findReferenceNearCaret('Keep honoring God', 5)).toBeNull();
  });
});
