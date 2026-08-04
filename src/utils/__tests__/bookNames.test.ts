import { resolveBookId, suggestBooks } from '../bookNames';

describe('suggestBooks', () => {
  it('returns John + 1–3 John for "jh"', () => {
    const names = suggestBooks('jh').map((b) => b.name);
    expect(names).toEqual(expect.arrayContaining(['John', '1 John', '2 John', '3 John']));
    expect(names[0]).toBe('John');
    expect(names).not.toContain('Jonah');
  });

  it('returns John family for "jo" / "john"', () => {
    expect(suggestBooks('jo').map((b) => b.name)).toEqual(
      expect.arrayContaining(['John', '1 John', '2 John', '3 John'])
    );
    expect(suggestBooks('john').map((b) => b.name)).toEqual(
      expect.arrayContaining(['John', '1 John', '2 John', '3 John'])
    );
  });

  it('matches common short abbreviations', () => {
    expect(suggestBooks('gen')[0]?.name).toBe('Genesis');
    expect(suggestBooks('ps')[0]?.name).toBe('Psalms');
    expect(suggestBooks('rev')[0]?.name).toBe('Revelation');
  });
});

describe('resolveBookId', () => {
  it('resolves "jh" to the Gospel of John for full references', () => {
    expect(resolveBookId('jh')).toBe(43);
  });

  it('resolves numbered John abbreviations', () => {
    expect(resolveBookId('1jn')).toBe(62);
    expect(resolveBookId('2jh')).toBe(63);
    expect(resolveBookId('3 john')).toBe(64);
  });
});
