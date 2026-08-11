import { joinLines, splitTranscript } from '../transcriptLines';

describe('splitTranscript', () => {
  it('splits a run of prose into sentences, keeping terminators', () => {
    const lines = splitTranscript(
      'Grace is free. It cost him everything! Do you see? That is the gospel.'
    );
    expect(lines.map((l) => l.text)).toEqual([
      'Grace is free.',
      'It cost him everything!',
      'Do you see?',
      'That is the gospel.',
    ]);
  });

  it('keeps a closing quote with its sentence', () => {
    const lines = splitTranscript('He said “it is finished.” Then he bowed his head.');
    expect(lines[0].text).toBe('He said “it is finished.”');
    expect(lines[1].text).toBe('Then he bowed his head.');
  });

  it('does not split on common abbreviations', () => {
    const lines = splitTranscript('Dr. Lloyd-Jones put it well. We should listen.');
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe('Dr. Lloyd-Jones put it well.');
  });

  it('does not split inside a decimal or mid-word period', () => {
    const lines = splitTranscript('About 3.5 million people. That is a lot.');
    expect(lines).toHaveLength(2);
    expect(lines[0].text).toBe('About 3.5 million people.');
  });

  it('collapses whitespace and newlines from the recogniser', () => {
    const lines = splitTranscript('  First   thing.\n\n  Second  thing. ');
    expect(lines.map((l) => l.text)).toEqual(['First thing.', 'Second thing.']);
  });

  it('keeps a trailing fragment with no terminator', () => {
    const lines = splitTranscript('A complete thought. and then trailing words');
    expect(lines[1].text).toBe('and then trailing words');
  });

  it('returns nothing for empty or whitespace input', () => {
    expect(splitTranscript('')).toEqual([]);
    expect(splitTranscript('    ')).toEqual([]);
  });

  it('gives every line a unique id for selection', () => {
    const lines = splitTranscript('One. Two. Three.');
    expect(new Set(lines.map((l) => l.id)).size).toBe(3);
  });
});

describe('joinLines', () => {
  it('joins picked lines back into one paragraph', () => {
    const lines = splitTranscript('One. Two. Three.');
    expect(joinLines([lines[0], lines[2]])).toBe('One. Three.');
  });

  it('is empty when nothing is picked', () => {
    expect(joinLines([])).toBe('');
  });
});
