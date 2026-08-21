import type { StrongsBrowseEntry } from '@/src/database/bible/queries';
import { buildLexiconRows, foldTransliteration, letterFor } from '../lexiconBrowse';

const entry = (number: string, transliteration: string | null): StrongsBrowseEntry => ({
  number,
  lemma: null,
  transliteration,
  gloss: null,
  language: null,
});

test('strips the glottal marks Hebrew transliterations lead with', () => {
  // 871 entries begin with ʼ and 639 with ʻ. Bucketing on the raw character
  // would file all 1,510 under '#'.
  expect(foldTransliteration('ʼÎyʻezrîy')).toBe('iyezriy');
  expect(foldTransliteration('ʻâbad')).toBe('abad');
  expect(letterFor(entry('H373', 'ʼÎyʻezrîy'))).toBe('I');
  expect(letterFor(entry('H5647', 'ʻâbad'))).toBe('A');
});

test('strips circumflexes and superscripts', () => {
  expect(foldTransliteration('Rôʼêh')).toBe('roeh');
  expect(foldTransliteration('mᵉlal')).toBe('mlal');
  expect(letterFor(entry('H7204', 'Rôʼêh'))).toBe('R');
  expect(letterFor(entry('H4449', 'mᵉlal'))).toBe('M');
});

test('Greek transliterations bucket on their first letter', () => {
  expect(letterFor(entry('G26', 'agápē'))).toBe('A');
  expect(letterFor(entry('G4102', 'pístis'))).toBe('P');
});

test('anything that folds to nothing lands under #', () => {
  expect(letterFor(entry('H1', ''))).toBe('#');
  expect(letterFor(entry('H2', null))).toBe('#');
  expect(letterFor(entry('H3', '···'))).toBe('#');
});

test('rows carry one heading per letter, in order, with an index for the rail', () => {
  const { rows, letterIndex } = buildLexiconRows([
    entry('G4102', 'pístis'),
    entry('G26', 'agápē'),
    entry('H2620', 'châçâh'),
  ]);

  const letters = rows.filter((r) => r.kind === 'lexLetter').map((r: any) => r.letter);
  expect(letters).toEqual(['A', 'C', 'P']);

  // Every heading index must actually point at that heading, or the rail
  // scrolls somewhere arbitrary.
  for (const [letter, index] of letterIndex) {
    const row = rows[index];
    expect(row.kind).toBe('lexLetter');
    expect((row as any).letter).toBe(letter);
  }
});

test('entries sort by transliteration, not by Strong’s number', () => {
  const { rows } = buildLexiconRows([entry('G9999', 'alpha'), entry('G1', 'zeta')]);
  const numbers = rows.filter((r) => r.kind === 'lexEntry').map((r: any) => r.entry.number);
  expect(numbers).toEqual(['G9999', 'G1']);
});

test('identical transliterations keep a stable order by number', () => {
  const { rows } = buildLexiconRows([entry('H9', 'chesed'), entry('H2', 'chesed')]);
  const numbers = rows.filter((r) => r.kind === 'lexEntry').map((r: any) => r.entry.number);
  expect(numbers).toEqual(['H2', 'H9']);
});

test('an empty lexicon produces no rows and no jump targets', () => {
  const { rows, letterIndex } = buildLexiconRows([]);
  expect(rows).toEqual([]);
  expect(letterIndex.size).toBe(0);
});
