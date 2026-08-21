import {
  formatVerseRanges,
  selectedVersesInOrder,
  useVerseSelectionStore,
} from '../verseSelectionStore';

beforeEach(() => {
  useVerseSelectionStore.setState({ bookId: null, chapter: null, verses: new Set() });
});

describe('toggle', () => {
  it('selects and deselects a verse', () => {
    const { toggle } = useVerseSelectionStore.getState();
    toggle(43, 3, 16);
    expect(useVerseSelectionStore.getState().verses.has(16)).toBe(true);
    toggle(43, 3, 16);
    expect(useVerseSelectionStore.getState().verses.has(16)).toBe(false);
  });

  it('selectOnly replaces the selection with one verse', () => {
    useVerseSelectionStore.getState().toggle(43, 3, 16);
    useVerseSelectionStore.getState().toggle(43, 3, 17);
    useVerseSelectionStore.getState().selectOnly(43, 3, 16);
    const s = useVerseSelectionStore.getState();
    expect(selectedVersesInOrder(s.verses)).toEqual([16]);
    expect(s.bookId).toBe(43);
    expect(s.chapter).toBe(3);
  });

  it('accumulates multiple verses in the same chapter', () => {
    const { toggle } = useVerseSelectionStore.getState();
    toggle(43, 3, 16);
    toggle(43, 3, 17);
    expect(selectedVersesInOrder(useVerseSelectionStore.getState().verses)).toEqual([16, 17]);
  });

  it('records which chapter the selection belongs to', () => {
    useVerseSelectionStore.getState().toggle(43, 3, 16);
    const s = useVerseSelectionStore.getState();
    expect(s.bookId).toBe(43);
    expect(s.chapter).toBe(3);
  });

  it('releases the chapter once the last verse is deselected', () => {
    const { toggle } = useVerseSelectionStore.getState();
    toggle(43, 3, 16);
    toggle(43, 3, 16);
    const s = useVerseSelectionStore.getState();
    expect(s.bookId).toBeNull();
    expect(s.chapter).toBeNull();
  });

  it('starts fresh when a tap lands in a different chapter', () => {
    const { toggle } = useVerseSelectionStore.getState();
    toggle(43, 3, 16);
    toggle(43, 4, 1);
    const s = useVerseSelectionStore.getState();
    expect(selectedVersesInOrder(s.verses)).toEqual([1]);
    expect(s.chapter).toBe(4);
  });

  it('replaces the identity of the set so subscribers re-evaluate', () => {
    const before = useVerseSelectionStore.getState().verses;
    useVerseSelectionStore.getState().toggle(43, 3, 16);
    expect(useVerseSelectionStore.getState().verses).not.toBe(before);
  });
});

describe('syncChapter', () => {
  it('clears a selection left behind in another chapter', () => {
    useVerseSelectionStore.getState().toggle(43, 3, 16);
    useVerseSelectionStore.getState().syncChapter(43, 4);
    expect(useVerseSelectionStore.getState().verses.size).toBe(0);
  });

  it('leaves the selection alone when the chapter matches', () => {
    useVerseSelectionStore.getState().toggle(43, 3, 16);
    const before = useVerseSelectionStore.getState().verses;
    useVerseSelectionStore.getState().syncChapter(43, 3);
    expect(useVerseSelectionStore.getState().verses).toBe(before);
  });

  it('does not churn state when nothing is selected', () => {
    const before = useVerseSelectionStore.getState().verses;
    useVerseSelectionStore.getState().syncChapter(1, 1);
    expect(useVerseSelectionStore.getState().verses).toBe(before);
  });
});

describe('formatVerseRanges', () => {
  it('collapses a run into a range', () => {
    expect(formatVerseRanges([1, 2, 3])).toBe('1-3');
  });

  it('keeps isolated verses separate', () => {
    expect(formatVerseRanges([1, 3, 5])).toBe('1, 3, 5');
  });

  it('mixes runs and singles', () => {
    expect(formatVerseRanges([1, 2, 3, 7, 9, 10])).toBe('1-3, 7, 9-10');
  });

  it('handles a lone verse', () => {
    expect(formatVerseRanges([16])).toBe('16');
  });

  it('handles a pair as a range', () => {
    expect(formatVerseRanges([16, 17])).toBe('16-17');
  });

  it('is empty for no selection', () => {
    expect(formatVerseRanges([])).toBe('');
  });
});
