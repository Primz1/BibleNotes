import { capitalizeFirst, titleCaseName } from '../displayCase';

describe('capitalizeFirst', () => {
  it('lifts the first letter of an English word', () => {
    expect(capitalizeFirst('love')).toBe('Love');
    expect(capitalizeFirst('faith')).toBe('Faith');
  });

  it('leaves an already-capitalised word alone', () => {
    expect(capitalizeFirst('Grace')).toBe('Grace');
    expect(capitalizeFirst('LORD')).toBe('LORD');
  });

  it('trims surrounding space', () => {
    expect(capitalizeFirst('  mercy  ')).toBe('Mercy');
  });

  it('survives empty input', () => {
    expect(capitalizeFirst('')).toBe('');
    expect(capitalizeFirst('   ')).toBe('');
  });

  it('only touches the first character of a phrase', () => {
    expect(capitalizeFirst('to love deeply')).toBe('To love deeply');
  });
});

describe('titleCaseName', () => {
  it('title-cases a topic the user typed in lower case', () => {
    expect(titleCaseName('sit')).toBe('Sit');
    expect(titleCaseName('quiet sitting')).toBe('Quiet Sitting');
  });

  it('keeps minor words lowercase inside the name', () => {
    expect(titleCaseName('fear of the lord')).toBe('Fear of the Lord');
    expect(titleCaseName('bread and wine')).toBe('Bread and Wine');
  });

  it('still capitalises a minor word when it leads', () => {
    expect(titleCaseName('the vine')).toBe('The Vine');
  });

  it('leaves an all-caps name untouched so pasted Nave’s names still match', () => {
    // "GRACE OF GOD" is a real topic name in study.db; rewriting it to
    // "Grace of God" would stop it matching the index it came from.
    expect(titleCaseName('GRACE OF GOD')).toBe('GRACE OF GOD');
    expect(titleCaseName('ABSTINENCE, TOTAL')).toBe('ABSTINENCE, TOTAL');
  });

  it('collapses stray whitespace', () => {
    expect(titleCaseName('  fear   of  the lord ')).toBe('Fear of the Lord');
  });

  it('preserves interior capitals the user meant', () => {
    expect(titleCaseName('mcCheyne readings')).toBe('McCheyne Readings');
  });

  it('survives empty input', () => {
    expect(titleCaseName('')).toBe('');
    expect(titleCaseName('   ')).toBe('');
  });
});

describe('what must not be capitalised', () => {
  // Greek and Hebrew lemmas are lowercase correctly; forcing a capital would
  // misspell the word. These helpers are for English display text only, so
  // the lexicon renders lemma/transliteration raw — this documents the rule.
  it('would alter a Greek lemma, which is why lemmas do not go through it', () => {
    expect(capitalizeFirst('ἀγάπη')).not.toBe('ἀγάπη');
  });
});
