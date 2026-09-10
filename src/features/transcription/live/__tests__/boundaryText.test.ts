import { rebaseRange, stitchChunk, trailingWords } from '../boundaryText';

describe('trailingWords', () => {
  it('takes the last few words', () => {
    expect(trailingWords('one two three four five six seven', 3)).toBe('five six seven');
  });

  it('returns everything when there are fewer than asked for', () => {
    expect(trailingWords('turn to Romans', 5)).toBe('turn to Romans');
  });

  it('handles empty and whitespace-only input', () => {
    expect(trailingWords('')).toBe('');
    expect(trailingWords('   \n ')).toBe('');
  });
});

describe('stitchChunk', () => {
  it('prepends the carried words and reports the prefix length', () => {
    const { text, prefixLength } = stitchChunk('turn with me to Romans', 'chapter 5 verse 8.');
    expect(text).toBe('turn with me to Romans chapter 5 verse 8.');
    expect(text.slice(prefixLength)).toBe('chapter 5 verse 8.');
  });

  it('strips terminators from the carried text', () => {
    // A full stop in the prefix would make the sentence walker break before
    // the chunk's own words, defeating the entire purpose of carrying them.
    const { text } = stitchChunk('and he said. Romans', 'chapter 5 verse 8.');
    expect(text).toBe('and he said Romans chapter 5 verse 8.');
  });

  it('passes the chunk through untouched when there is nothing to carry', () => {
    const { text, prefixLength } = stitchChunk('', 'Romans chapter 5 verse 8.');
    expect(text).toBe('Romans chapter 5 verse 8.');
    expect(prefixLength).toBe(0);
  });
});

describe('rebaseRange', () => {
  it('is a no-op without a prefix', () => {
    expect(rebaseRange([4, 9], 0)).toEqual([4, 9]);
  });

  it('shifts a range back onto the chunk text', () => {
    expect(rebaseRange([10, 20], 7)).toEqual([3, 13]);
  });

  it('drops a match that lies wholly in the carried prefix', () => {
    // That reference belonged to the previous window and was reported there.
    expect(rebaseRange([0, 6], 7)).toBeNull();
  });

  it('keeps a match that straddles the boundary, clamped at zero', () => {
    expect(rebaseRange([3, 15], 7)).toEqual([0, 8]);
  });
});
