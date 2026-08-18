import { hasRedLetter, parseSpans, segmentVerse } from '../redLetter';

const VERSE = 'But he answered, "It is written," and then he left.';

describe('parseSpans', () => {
  it('parses a single range', () => {
    expect(parseSpans('16-34')).toEqual([[16, 34]]);
  });

  it('parses multiple ranges', () => {
    expect(parseSpans('4-9,20-25')).toEqual([
      [4, 9],
      [20, 25],
    ]);
  });

  it('drops malformed parts rather than throwing', () => {
    expect(parseSpans('4-9,garbage,20-25')).toEqual([
      [4, 9],
      [20, 25],
    ]);
    expect(parseSpans('')).toEqual([]);
    expect(parseSpans('5')).toEqual([]);
  });

  it('rejects inverted and negative ranges', () => {
    expect(parseSpans('9-4')).toEqual([]);
    expect(parseSpans('5-5')).toEqual([]);
    expect(parseSpans('-3-7')).toEqual([]);
  });
});

describe('segmentVerse fast paths', () => {
  it('returns one plain segment when there is no red-letter row', () => {
    const segs = segmentVerse(VERSE, undefined);
    expect(segs).toEqual([{ text: VERSE, red: false }]);
  });

  it('returns one red segment for a whole-verse row', () => {
    const segs = segmentVerse(VERSE, null);
    expect(segs).toEqual([{ text: VERSE, red: true }]);
  });

  it('falls back to plain text when the spans string is unusable', () => {
    expect(segmentVerse(VERSE, 'nonsense')).toEqual([{ text: VERSE, red: false }]);
  });
});

describe('segmentVerse partial verses', () => {
  it('splits into plain, red, plain', () => {
    const start = VERSE.indexOf('"It');
    const end = VERSE.indexOf('written,"') + 'written,"'.length;
    const segs = segmentVerse(VERSE, `${start}-${end}`);
    expect(segs).toHaveLength(3);
    expect(segs[0]).toEqual({ text: 'But he answered, ', red: false });
    expect(segs[1].red).toBe(true);
    expect(segs[1].text).toBe('"It is written,"');
    expect(segs[2].red).toBe(false);
  });

  it('always reconstructs the original text exactly', () => {
    for (const spans of ['0-3', '4-9', '17-33', '4-9,20-25', '0-51']) {
      const joined = segmentVerse(VERSE, spans)
        .map((s) => s.text)
        .join('');
      expect(joined).toBe(VERSE);
    }
  });

  it('handles a span that starts at zero without an empty leading segment', () => {
    const segs = segmentVerse(VERSE, '0-3');
    expect(segs[0]).toEqual({ text: 'But', red: true });
    expect(segs).toHaveLength(2);
  });

  it('handles a span running to the very end', () => {
    const segs = segmentVerse(VERSE, `${VERSE.length - 5}-${VERSE.length}`);
    expect(segs[segs.length - 1].red).toBe(true);
    expect(segs.map((s) => s.text).join('')).toBe(VERSE);
  });

  it('produces alternating segments for multiple spans', () => {
    const segs = segmentVerse(VERSE, '4-9,20-25');
    expect(segs.map((s) => s.red)).toEqual([false, true, false, true, false]);
  });

  it('clamps ranges that overrun the text', () => {
    const segs = segmentVerse(VERSE, `10-${VERSE.length + 500}`);
    expect(segs.map((s) => s.text).join('')).toBe(VERSE);
    expect(segs[segs.length - 1].red).toBe(true);
  });

  it('ignores an overlapping second span rather than duplicating text', () => {
    const segs = segmentVerse(VERSE, '10-20,15-25');
    expect(segs.map((s) => s.text).join('')).toBe(VERSE);
  });

  it('keeps the node count proportional to spans, not words', () => {
    // The whole point of the design: a 10-word verse with one span is 3 nodes.
    expect(segmentVerse(VERSE, '17-33')).toHaveLength(3);
    expect(segmentVerse(VERSE, '4-9,20-25')).toHaveLength(5);
  });
});

describe('hasRedLetter', () => {
  it('is false only when there is no row at all', () => {
    expect(hasRedLetter(undefined)).toBe(false);
    expect(hasRedLetter(null)).toBe(true);
    expect(hasRedLetter('4-9')).toBe(true);
  });
});
