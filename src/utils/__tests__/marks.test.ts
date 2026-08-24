import type { Mark } from '@/src/types/blocks';

import { addMark, markAt, remapMarks, removeMarksIn, toSegments } from '../marks';

function ref(start: number, end: number, label = 'Psalms 18:2'): Mark {
  return { type: 'ref', start, end, label };
}

describe('toSegments', () => {
  it('returns a single segment when there are no marks', () => {
    // The fast path: an ordinary paragraph must not be split into spans.
    expect(toSegments('Keep honoring God')).toEqual([
      { text: 'Keep honoring God', mark: null },
    ]);
  });

  it('splits a marked reference out of the middle of a line', () => {
    const text = 'Hide in the rock ps18v2 today';
    const segments = toSegments(text, [ref(17, 23)]);

    expect(segments.map((s) => s.text)).toEqual(['Hide in the rock ', 'ps18v2', ' today']);
    expect(segments.map((s) => s.mark?.type ?? null)).toEqual([null, 'ref', null]);
  });

  it('handles a mark that runs to the end of the line', () => {
    const text = 'Seek God 1sam30:8';
    expect(toSegments(text, [ref(9, 17)]).map((s) => s.text)).toEqual([
      'Seek God ',
      '1sam30:8',
    ]);
  });

  it('keeps two marks on one line in order', () => {
    const text = 'rock ps18v2, matt7:24-25';
    const segments = toSegments(text, [ref(5, 11), ref(13, 24, 'Matthew 7:24-25')]);
    expect(segments.map((s) => s.text)).toEqual([
      'rock ',
      'ps18v2',
      ', ',
      'matt7:24-25',
    ]);
  });

  it('reassembles into exactly the original text', () => {
    const text = 'turn pressure into purpose 1sam22:1-2 and rest';
    const segments = toSegments(text, [ref(27, 37, '1 Samuel 22:1-2')]);
    expect(segments.map((s) => s.text).join('')).toBe(text);
  });
});

describe('remapMarks — typing around a marked verse', () => {
  const text = 'Seek God 1sam30:8';
  const marks = [ref(9, 17, '1 Samuel 30:8')];

  it('slides the mark along when text is inserted before it', () => {
    const next = 'Please Seek God 1sam30:8';
    const [m] = remapMarks(marks, text, next);
    expect(next.slice(m.start, m.end)).toBe('1sam30:8');
  });

  it('pulls the mark back when text is deleted before it', () => {
    const next = 'Seek 1sam30:8';
    const [m] = remapMarks(marks, text, next);
    expect(next.slice(m.start, m.end)).toBe('1sam30:8');
  });

  it('leaves the mark alone when text is appended after it', () => {
    const next = 'Seek God 1sam30:8 and rest';
    const [m] = remapMarks(marks, text, next);
    expect(next.slice(m.start, m.end)).toBe('1sam30:8');
  });

  it('drops the mark when a character is backspaced out of the reference', () => {
    // This is the whole "it should not be permanent" requirement: edit into
    // the verse and it goes back to being plain text.
    const next = 'Seek God 1sam30:';
    expect(remapMarks(marks, text, next)).toEqual([]);
  });

  it('drops the mark when the reference is deleted outright', () => {
    expect(remapMarks(marks, text, 'Seek God ')).toEqual([]);
  });

  it('drops the mark when a character is typed into the middle of it', () => {
    expect(remapMarks(marks, text, 'Seek God 1sam301:8')).toEqual([]);
  });

  it('keeps the mark when nothing changed', () => {
    expect(remapMarks(marks, text, text)).toEqual(marks);
  });

  it('survives clearing the line without throwing', () => {
    expect(remapMarks(marks, text, '')).toEqual([]);
  });

  it('moves only the marks after the edit, keeping earlier ones put', () => {
    const line = 'rock ps18v2, matt7:24-25';
    const two = [ref(5, 11), ref(13, 24, 'Matthew 7:24-25')];
    const next = 'the rock ps18v2, matt7:24-25';

    const moved = remapMarks(two, line, next);

    expect(moved.map((m) => next.slice(m.start, m.end))).toEqual([
      'ps18v2',
      'matt7:24-25',
    ]);
  });
});

describe('addMark / removeMarksIn / markAt', () => {
  it('adds a mark and keeps the list ordered', () => {
    const marks = addMark([ref(13, 24)], ref(5, 11), 24);
    expect(marks.map((m) => m.start)).toEqual([5, 13]);
  });

  it('replaces an overlapping mark of the same type rather than stacking', () => {
    const marks = addMark([ref(9, 17)], ref(9, 20), 20);
    expect(marks).toHaveLength(1);
    expect(marks[0].end).toBe(20);
  });

  it('drops zero-width marks', () => {
    expect(addMark([], ref(5, 5), 20)).toEqual([]);
  });

  it('clamps a mark that runs past the end of the text', () => {
    const [m] = addMark([], ref(0, 99), 10);
    expect(m.end).toBe(10);
  });

  it('removes marks overlapping a span, leaving the rest', () => {
    const marks = removeMarksIn([ref(5, 11), ref(13, 24)], 'ref', 4, 12);
    expect(marks.map((m) => m.start)).toEqual([13]);
  });

  it('finds the mark under the caret, and nothing outside it', () => {
    const marks = [ref(9, 17)];
    expect(markAt(marks, 'ref', 12)?.start).toBe(9);
    expect(markAt(marks, 'ref', 3)).toBeNull();
  });
});
