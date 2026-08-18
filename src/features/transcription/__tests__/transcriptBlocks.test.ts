import { buildTranscriptBlocks, SENTENCES_PER_PARAGRAPH } from '../transcriptBlocks';
import type { DetectedReference } from '../detectReferences';

function ref(
  label: string,
  at: number,
  tier: DetectedReference['tier'] = 'high'
): DetectedReference {
  return {
    id: label,
    bookId: 43,
    chapter: 3,
    verseStart: 16,
    label,
    preview: '',
    tier,
    source: 'spoken-citation',
    charRange: [at, at + 1],
  };
}

describe('buildTranscriptBlocks', () => {
  it('returns nothing for an empty transcript', () => {
    expect(buildTranscriptBlocks('')).toEqual([]);
    expect(buildTranscriptBlocks('   ')).toEqual([]);
  });

  it('never produces one giant block', () => {
    const sentences = Array.from({ length: 12 }, (_, i) => `Sentence number ${i}.`).join(' ');
    const blocks = buildTranscriptBlocks(sentences);
    expect(blocks.length).toBeGreaterThan(1);
    expect(blocks.every((b) => b.type === 'paragraph')).toBe(true);
  });

  it('groups sentences into paragraphs of the configured size', () => {
    const sentences = Array.from({ length: 6 }, (_, i) => `S${i}.`).join(' ');
    const blocks = buildTranscriptBlocks(sentences);
    expect(blocks).toHaveLength(6 / SENTENCES_PER_PARAGRAPH);
  });

  it('keeps all the words', () => {
    const text = 'One thing. Two thing. Three thing. Four thing.';
    const joined = buildTranscriptBlocks(text)
      .filter((b) => b.type === 'paragraph')
      .map((b) => (b.type === 'paragraph' ? b.text : ''))
      .join(' ');
    expect(joined).toBe(text);
  });

  it('places a high-tier reference inline at the paragraph it was spoken in', () => {
    const text = 'First. Second. Third. Fourth. Fifth. Sixth.';
    // Offset 0 falls in the first paragraph.
    const blocks = buildTranscriptBlocks(text, [ref('John 3:16', 0)]);
    expect(blocks[0].type).toBe('paragraph');
    expect(blocks[1].type).toBe('scripture');
  });

  it('places a later reference in a later paragraph', () => {
    const text = 'First. Second. Third. Fourth. Fifth. Sixth.';
    const blocks = buildTranscriptBlocks(text, [ref('John 3:16', text.indexOf('Fourth'))]);
    const scriptureIndex = blocks.findIndex((b) => b.type === 'scripture');
    expect(scriptureIndex).toBeGreaterThan(1);
  });

  it('leaves medium-tier references out of the note', () => {
    const text = 'First. Second. Third.';
    const blocks = buildTranscriptBlocks(text, [ref('John 3:16', 0, 'medium')]);
    expect(blocks.some((b) => b.type === 'scripture')).toBe(false);
  });

  it('inserts a repeated reference only once', () => {
    const text = 'First. Second. Third. Fourth. Fifth. Sixth.';
    const blocks = buildTranscriptBlocks(text, [
      ref('John 3:16', 0),
      ref('John 3:16', text.indexOf('Fourth')),
    ]);
    expect(blocks.filter((b) => b.type === 'scripture')).toHaveLength(1);
  });

  it('still appends a reference whose range falls outside the text', () => {
    // Recovered quotations carry no offset; they must not be silently dropped.
    const text = 'First. Second.';
    const blocks = buildTranscriptBlocks(text, [ref('Romans 8:1', 9999)]);
    expect(blocks[blocks.length - 1].type).toBe('scripture');
  });

  it('gives every block a distinct id', () => {
    const text = 'First. Second. Third. Fourth.';
    const blocks = buildTranscriptBlocks(text, [ref('John 3:16', 0)]);
    expect(new Set(blocks.map((b) => b.id)).size).toBe(blocks.length);
  });
});
