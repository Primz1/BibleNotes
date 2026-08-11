import type { Block } from '@/src/types/blocks';
import { convertBlockToType, createSameType } from '../blockFormat';
import { getHeadingLevel, headingBlockFields, headingTypeScale } from '../headingStyle';

describe('headingStyle', () => {
  it('defaults a missing level to 2', () => {
    expect(getHeadingLevel({ id: '1', type: 'heading', level: 2, text: '' })).toBe(2);
  });

  it('scales type by level', () => {
    expect(headingTypeScale(1).fontSize).toBeGreaterThan(headingTypeScale(2).fontSize);
    expect(headingTypeScale(2).fontSize).toBeGreaterThan(headingTypeScale(3).fontSize);
  });

  it('only persists underline when it is on', () => {
    expect(headingBlockFields(2, false)).toEqual({ level: 2 });
    expect(headingBlockFields(1, true)).toEqual({ level: 1, underline: true });
  });
});

describe('heading formatting via the toolbar', () => {
  const paragraph: Block = { id: 'b1', type: 'paragraph', text: 'Grace alone' };

  it('applies a chosen level and underline, keeping the text', () => {
    expect(convertBlockToType(paragraph, 'heading', { headingLevel: 1, underline: true })).toEqual({
      id: 'b1',
      type: 'heading',
      text: 'Grace alone',
      level: 1,
      underline: true,
    });
  });

  it('defaults to level 2 with no underline', () => {
    expect(convertBlockToType(paragraph, 'heading')).toEqual({
      id: 'b1',
      type: 'heading',
      text: 'Grace alone',
      level: 2,
    });
  });

  it('keeps the existing level when only toggling underline', () => {
    const h3: Block = { id: 'b1', type: 'heading', level: 3, text: 'Point three' };
    expect(convertBlockToType(h3, 'heading', { underline: true })).toEqual({
      id: 'b1',
      type: 'heading',
      text: 'Point three',
      level: 3,
      underline: true,
    });
  });

  it('can turn an underline back off', () => {
    const underlined: Block = {
      id: 'b1',
      type: 'heading',
      level: 2,
      text: 'Title',
      underline: true,
    };
    expect(convertBlockToType(underlined, 'heading', { underline: false })).toEqual({
      id: 'b1',
      type: 'heading',
      text: 'Title',
      level: 2,
    });
  });

  it('carries level and underline onto the next line on Enter', () => {
    const underlined: Block = {
      id: 'b1',
      type: 'heading',
      level: 1,
      text: 'First',
      underline: true,
    };
    expect(createSameType(underlined, 'new')).toEqual({
      id: 'new',
      type: 'heading',
      text: '',
      level: 1,
      underline: true,
    });
  });
});
