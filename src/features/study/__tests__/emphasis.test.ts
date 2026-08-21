import type { TopicRoot } from '@/src/database/study/queries';
import { emphasisStems, splitEmphasis, stemWord } from '../emphasis';

/**
 * Emphasis lands on Scripture, so a wrong match is worse than no match. These
 * assert both directions: the words that must light up, and the ones that
 * must not.
 */

const root = (renderings: string[]): TopicRoot => ({
  strongsNumber: 'H0000',
  lemma: null,
  transliteration: null,
  language: 'hebrew',
  definition: null,
  renderings,
  verseCount: 1,
  basis: 'concentration',
});

const joinEmphasised = (text: string, stems: Set<string>) =>
  splitEmphasis(text, stems)
    .filter((s) => s.emphasis)
    .map((s) => s.text.trim())
    .filter(Boolean);

test('the topic name itself is emphasised', () => {
  const stems = emphasisStems('FAITH', []);
  expect(joinEmphasised('the just shall live by faith', stems)).toEqual(['faith']);
});

test("a root's other renderings are emphasised — the whole point", () => {
  // châsâh: Nave's files this verse under FAITH, but the KJV says "trust".
  const stems = emphasisStems('FAITH', [root(['refuge', 'trust', 'seek'])]);
  const found = joinEmphasised('he is a buckler to all them that trust in him', stems);
  expect(found).toEqual(['trust']);
});

test('inflections match through the stemmer', () => {
  const stems = emphasisStems('FAITH', [root(['believe'])]);
  expect(joinEmphasised('they believed his words', stems)).toEqual(['believed']);
  expect(joinEmphasised('a faithful man', stems)).toEqual(['faithful']);
});

test('common words are never emphasised, even when a root renders as one', () => {
  // The BSB alignment is loose and yields junk renderings like "and"/"the".
  const stems = emphasisStems('MERCY', [root(['and', 'the', 'is', 'lord'])]);
  const segments = splitEmphasis('And the LORD is good', stems);
  expect(segments.every((s) => !s.emphasis)).toBe(true);
});

test('short words cannot trigger emphasis', () => {
  const stems = emphasisStems('JOY', [root(['joy'])]);
  // "joy" is below the minimum stem length; emphasising 3-letter words would
  // scatter matches across unrelated text.
  expect(joinEmphasised('shout for joy', stems)).toEqual([]);
});

test('an unrelated word is left alone', () => {
  const stems = emphasisStems('FAITH', [root(['trust'])]);
  expect(joinEmphasised('the mountains melted before the Lord', stems)).toEqual([]);
});

test('the verse reassembles exactly, punctuation and all', () => {
  const stems = emphasisStems('FAITH', [root(['trust'])]);
  const text = 'Trust in the LORD, and do good; so shalt thou dwell.';
  expect(splitEmphasis(text, stems).map((s) => s.text).join('')).toBe(text);
});

test('no stems means one plain segment', () => {
  expect(splitEmphasis('some text', new Set())).toEqual([{ text: 'some text', emphasis: false }]);
});

test('empty text is handled without throwing', () => {
  expect(splitEmphasis('', emphasisStems('FAITH', []))).toEqual([{ text: '', emphasis: false }]);
});

test('stemWord strips the suffixes the KJV actually uses', () => {
  expect(stemWord('loveth')).toBe('lov');
  expect(stemWord('trusted')).toBe('trust');
  expect(stemWord('faithfulness')).toBe('faith');
  expect(stemWord('mercies')).toBe('merci');
});

test('multi-word topic names contribute each significant word', () => {
  const stems = emphasisStems('GRACE OF GOD', []);
  expect(stems.has('grace')).toBe(true);
  // "of" and "god" are skipped — one is a stopword, the other too common to
  // emphasise usefully across Scripture.
  expect(stems.has('god')).toBe(false);
});
