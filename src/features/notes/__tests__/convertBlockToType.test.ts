import {
  convertBlockToType,
  createSameType,
  planFormatEnter,
  planFormatEnterAtCaret,
  unwrapToParagraph,
} from '../blockFormat';
import type { Block } from '@/src/types/blocks';

describe('convertBlockToType', () => {
  const paragraph: Block = { id: 'b1', type: 'paragraph', text: 'Grace alone' };

  it('turns a paragraph into a bullet keeping the text', () => {
    expect(convertBlockToType(paragraph, 'bullet')).toEqual({
      id: 'b1',
      type: 'bullet',
      text: 'Grace alone',
    });
  });

  it('turns a paragraph into a heading', () => {
    expect(convertBlockToType(paragraph, 'heading')).toEqual({
      id: 'b1',
      type: 'heading',
      level: 2,
      text: 'Grace alone',
    });
  });

  it('turns a paragraph into a quote', () => {
    expect(convertBlockToType(paragraph, 'quote')).toEqual({
      id: 'b1',
      type: 'quote',
      text: 'Grace alone',
    });
  });

  it('turns a parsable reference into a scripture label', () => {
    const refLine: Block = { id: 'b1', type: 'paragraph', text: 'John 3:16' };
    expect(convertBlockToType(refLine, 'scripture')).toEqual({
      id: 'b1',
      type: 'scripture',
      refId: 'b1',
      label: 'John 3:16',
      note: '',
    });
  });

  it('keeps freeform text as a note above an empty scripture label', () => {
    expect(convertBlockToType(paragraph, 'scripture')).toEqual({
      id: 'b1',
      type: 'scripture',
      refId: 'b1',
      label: '',
      note: 'Grace alone',
    });
  });

  it('turns scripture note back into a bullet', () => {
    const scripture: Block = {
      id: 'b2',
      type: 'scripture',
      refId: 'r1',
      label: 'John 3:16',
      note: 'Key verse',
    };
    expect(convertBlockToType(scripture, 'bullet')).toEqual({
      id: 'b2',
      type: 'bullet',
      text: 'Key verse',
    });
  });

  it('preserves checklist checked state when staying a checklist', () => {
    const checklist: Block = {
      id: 'b3',
      type: 'checklist',
      text: 'Pray',
      checked: true,
    };
    expect(convertBlockToType(checklist, 'checklist')).toEqual(checklist);
  });
});

describe('unwrapToParagraph', () => {
  it('strips a bullet back to a paragraph keeping the text', () => {
    const bullet: Block = { id: 'b1', type: 'bullet', text: 'Grace alone' };
    expect(unwrapToParagraph(bullet)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'Grace alone',
    });
  });

  it('strips a heading back to a paragraph keeping the text', () => {
    const heading: Block = { id: 'b1', type: 'heading', level: 2, text: 'Sermon title' };
    expect(unwrapToParagraph(heading)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'Sermon title',
    });
  });

  it('strips a checklist item back to a paragraph, dropping checked state', () => {
    const checklist: Block = { id: 'b1', type: 'checklist', text: 'Pray', checked: true };
    expect(unwrapToParagraph(checklist)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'Pray',
    });
  });

  it('strips a quote back to a paragraph keeping the text', () => {
    const quote: Block = { id: 'b1', type: 'quote', text: 'For God so loved' };
    expect(unwrapToParagraph(quote)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'For God so loved',
    });
  });

  it('strips a note link back to a paragraph keeping the label', () => {
    const noteLink: Block = { id: 'b1', type: 'noteLink', targetId: '', label: 'Last week' };
    expect(unwrapToParagraph(noteLink)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'Last week',
    });
  });

  it('strips a scripture card to a paragraph preferring the note over the reference', () => {
    const scripture: Block = {
      id: 'b1',
      type: 'scripture',
      refId: 'r1',
      label: 'John 3:16',
      note: 'Key verse',
    };
    expect(unwrapToParagraph(scripture)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'Key verse',
    });
  });

  it('falls back to the reference label when a scripture card has no note', () => {
    const scripture: Block = {
      id: 'b1',
      type: 'scripture',
      refId: 'r1',
      label: 'John 3:16',
      note: '',
    };
    expect(unwrapToParagraph(scripture)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'John 3:16',
    });
  });

  it('returns null for an already-plain paragraph', () => {
    const paragraph: Block = { id: 'b1', type: 'paragraph', text: 'Hi' };
    expect(unwrapToParagraph(paragraph)).toBeNull();
  });

  it('keeps a quote attribution when unwrapping so it is not lost', () => {
    const quote: Block = {
      id: 'b1',
      type: 'quote',
      text: 'A Bible that is falling apart',
      attribution: 'Charles Spurgeon',
    };
    expect(unwrapToParagraph(quote)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'A Bible that is falling apart — Charles Spurgeon',
    });
  });

  it('leaves quote text alone when there is no attribution', () => {
    const quote: Block = { id: 'b1', type: 'quote', text: 'Sola gratia' };
    expect(unwrapToParagraph(quote)).toEqual({
      id: 'b1',
      type: 'paragraph',
      text: 'Sola gratia',
    });
  });
});

describe('planFormatEnter', () => {
  const bullet: Block = { id: 'b1', type: 'bullet', text: 'Grace' };

  it('continues the list with an empty same-type block at end', () => {
    expect(planFormatEnter(bullet, 'Grace\n')).toEqual({
      kind: 'split',
      before: 'Grace',
      after: '',
    });
  });

  it('splits mid-line into two same-type halves', () => {
    expect(planFormatEnter(bullet, 'Gra\nce')).toEqual({
      kind: 'split',
      before: 'Gra',
      after: 'ce',
    });
  });

  it('inserts empty same-type above when Enter is at the start', () => {
    expect(planFormatEnter(bullet, '\nGrace')).toEqual({
      kind: 'insertAbove',
      text: 'Grace',
    });
  });

  it('unwraps an empty formatted line (double Enter)', () => {
    expect(planFormatEnter({ ...bullet, text: '' }, '\n')).toEqual({
      kind: 'unwrap',
    });
  });

  it('ignores paragraphs (soft newlines stay in the block)', () => {
    const paragraph: Block = { id: 'b1', type: 'paragraph', text: 'Hi' };
    expect(planFormatEnter(paragraph, 'Hi\n')).toBeNull();
  });

  it('plans a split from caret position without a newline', () => {
    expect(planFormatEnterAtCaret(bullet, 'Grace', 5)).toEqual({
      kind: 'split',
      before: 'Grace',
      after: '',
    });
    expect(planFormatEnterAtCaret(bullet, 'Grace', 0)).toEqual({
      kind: 'insertAbove',
      text: 'Grace',
    });
    expect(planFormatEnterAtCaret({ ...bullet, text: '' }, '', 0)).toEqual({
      kind: 'unwrap',
    });
  });
});

describe('quote exit rules', () => {
  const quote: Block = { id: 'q1', type: 'quote', text: 'Grace abounds.' };

  it('exits to a plain paragraph on Enter after a full stop', () => {
    expect(planFormatEnterAtCaret(quote, 'Grace abounds.', 14)).toEqual({
      kind: 'exitToParagraph',
      text: 'Grace abounds.',
    });
  });

  it('exits after a question mark or exclamation too', () => {
    expect(planFormatEnterAtCaret(quote, 'Is it not?', 10)).toMatchObject({
      kind: 'exitToParagraph',
    });
    expect(planFormatEnterAtCaret(quote, 'Amen!', 5)).toMatchObject({
      kind: 'exitToParagraph',
    });
  });

  it('exits when the full stop sits inside a closing quote mark', () => {
    expect(planFormatEnterAtCaret(quote, '“Grace abounds.”', 16)).toMatchObject({
      kind: 'exitToParagraph',
    });
  });

  it('keeps quoting when the line has not ended a sentence', () => {
    expect(planFormatEnterAtCaret(quote, 'Grace abounds', 13)).toEqual({
      kind: 'split',
      before: 'Grace abounds',
      after: '',
    });
  });

  it('still splits mid-sentence rather than exiting', () => {
    expect(planFormatEnterAtCaret(quote, 'Grace abounds.', 6)).toEqual({
      kind: 'split',
      before: 'Grace ',
      after: 'abounds.',
    });
  });

  it('does not apply the exit rule to bullets', () => {
    const bullet: Block = { id: 'b1', type: 'bullet', text: 'Pray always.' };
    expect(planFormatEnterAtCaret(bullet, 'Pray always.', 12)).toEqual({
      kind: 'split',
      before: 'Pray always.',
      after: '',
    });
  });
});

describe('createSameType', () => {
  it('clones a bullet as an empty bullet', () => {
    const bullet: Block = { id: 'b1', type: 'bullet', text: 'Grace' };
    expect(createSameType(bullet, 'new')).toEqual({
      id: 'new',
      type: 'bullet',
      text: '',
    });
  });

  it('preserves numbered list style when cloning', () => {
    const bullet: Block = { id: 'b1', type: 'bullet', text: 'Grace', listStyle: 'number' };
    expect(createSameType(bullet, 'new')).toEqual({
      id: 'new',
      type: 'bullet',
      text: '',
      listStyle: 'number',
    });
  });

  it('clones a checklist unchecked with text', () => {
    const checklist: Block = { id: 'b1', type: 'checklist', text: 'Pray', checked: true };
    expect(createSameType(checklist, 'new', 'Amen')).toEqual({
      id: 'new',
      type: 'checklist',
      text: 'Amen',
      checked: false,
    });
  });
});
