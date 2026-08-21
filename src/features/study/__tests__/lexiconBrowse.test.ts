import type { StrongsBrowseEntry } from '@/src/database/bible/queries';
import { buildLexiconRows, foldTransliteration, letterFor } from '../lexiconBrowse';

/**
 * Ordering and bucketing now happen in the build (see `sort_key` / `letter` on
 * the strongs table). The fold is still tested here because the build applies
 * exactly this algorithm, and `letterFor` still falls back to it for a database
 * written before those columns existed.
 */

const entry = (
  number: string,
  transliteration: string | null,
  letter = ''
): StrongsBrowseEntry => ({
  number,
  lemma: null,
  transliteration,
  gloss: null,
  language: null,
  letter,
});

test('strips the glottal marks Hebrew transliterations lead with', () => {
  // 871 entries begin with ʼ and 639 with ʻ. Bucketing on the raw character
  // would file all 1,510 under '#'.
  expect(foldTransliteration('ʼÎyʻezrîy')).toBe('iyezriy');
  expect(foldTransliteration('ʻâbad')).toBe('abad');
});

test('strips circumflexes and superscripts', () => {
  expect(foldTransliteration('Rôʼêh')).toBe('roeh');
  expect(foldTransliteration('mᵉlal')).toBe('mlal');
});

test('letterFor prefers the bucket the build stored', () => {
  // Stored value wins even when the fold would disagree — the build is the
  // single source of truth for ordering, and the two must not drift.
  expect(letterFor(entry('H1', 'ʼÎyʻezrîy', 'I'))).toBe('I');
  expect(letterFor(entry('G26', 'agápē', 'A'))).toBe('A');
});

test('letterFor falls back to folding when the column is absent', () => {
  expect(letterFor(entry('H373', 'ʼÎyʻezrîy'))).toBe('I');
  expect(letterFor(entry('H7204', 'Rôʼêh'))).toBe('R');
  expect(letterFor(entry('G4102', 'pístis'))).toBe('P');
});

test('anything that folds to nothing lands under #', () => {
  expect(letterFor(entry('H1', ''))).toBe('#');
  expect(letterFor(entry('H2', null))).toBe('#');
  expect(letterFor(entry('H3', '···'))).toBe('#');
});

test('headings are inserted where the bucket changes, and nowhere else', () => {
  const { rows } = buildLexiconRows([
    entry('G26', 'agápē', 'A'),
    entry('H1', 'ʼâb', 'A'),
    entry('H2620', 'châçâh', 'C'),
    entry('G4102', 'pístis', 'P'),
  ]);
  expect(rows.filter((r) => r.kind === 'lexLetter').map((r: any) => r.letter)).toEqual([
    'A',
    'C',
    'P',
  ]);
  expect(rows.filter((r) => r.kind === 'lexEntry')).toHaveLength(4);
});

test('input order is preserved — the build already sorted it', () => {
  const { rows } = buildLexiconRows([entry('G9999', 'zeta', 'Z'), entry('G1', 'alpha', 'A')]);
  const numbers = rows.filter((r) => r.kind === 'lexEntry').map((r: any) => r.entry.number);
  expect(numbers).toEqual(['G9999', 'G1']);
});

test('every heading index points at that heading, or the rail jumps wrong', () => {
  const { rows, letterIndex } = buildLexiconRows([
    entry('G26', 'agápē', 'A'),
    entry('H2620', 'châçâh', 'C'),
    entry('G4102', 'pístis', 'P'),
  ]);
  for (const [letter, index] of letterIndex) {
    expect(rows[index].kind).toBe('lexLetter');
    expect((rows[index] as any).letter).toBe(letter);
  }
});

test('an empty lexicon produces no rows and no jump targets', () => {
  const { rows, letterIndex } = buildLexiconRows([]);
  expect(rows).toEqual([]);
  expect(letterIndex.size).toBe(0);
});
