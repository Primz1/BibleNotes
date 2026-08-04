import { convertBlockToType } from '../blockFormat';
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

  it('turns text into scripture using the line as the label', () => {
    expect(convertBlockToType(paragraph, 'scripture')).toEqual({
      id: 'b1',
      type: 'scripture',
      refId: 'b1',
      label: 'Grace alone',
    });
  });

  it('turns scripture back into a bullet using the label as text', () => {
    const scripture: Block = {
      id: 'b2',
      type: 'scripture',
      refId: 'r1',
      label: 'John 3:16',
    };
    expect(convertBlockToType(scripture, 'bullet')).toEqual({
      id: 'b2',
      type: 'bullet',
      text: 'John 3:16',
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
