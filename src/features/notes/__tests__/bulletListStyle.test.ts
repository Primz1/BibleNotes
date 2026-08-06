import type { Block } from '@/src/types/blocks';
import {
  bulletMarkerLabel,
  consecutiveBulletIndex,
  getBulletListStyle,
} from '../bulletListStyle';

describe('bulletListStyle', () => {
  it('defaults missing listStyle to disc', () => {
    expect(getBulletListStyle({ id: '1', type: 'bullet', text: '' })).toBe('disc');
  });

  it('formats markers', () => {
    expect(bulletMarkerLabel('disc', 1)).toBe('•');
    expect(bulletMarkerLabel('dash', 1)).toBe('–');
    expect(bulletMarkerLabel('asterisk', 1)).toBe('*');
    expect(bulletMarkerLabel('number', 3)).toBe('3.');
    expect(bulletMarkerLabel('letter', 1)).toBe('a.');
    expect(bulletMarkerLabel('letter', 2)).toBe('b.');
    expect(bulletMarkerLabel('letter', 27)).toBe('aa.');
  });

  it('counts consecutive same-style bullets among siblings', () => {
    const siblings: Block[] = [
      { id: 'p', type: 'paragraph', text: 'Hi' },
      { id: '1', type: 'bullet', text: 'One', listStyle: 'number' },
      { id: '2', type: 'bullet', text: 'Two', listStyle: 'number' },
      { id: '3', type: 'bullet', text: 'Disc' },
      { id: '4', type: 'bullet', text: 'Again', listStyle: 'number' },
    ];
    expect(consecutiveBulletIndex(siblings, '1')).toBe(1);
    expect(consecutiveBulletIndex(siblings, '2')).toBe(2);
    expect(consecutiveBulletIndex(siblings, '3')).toBe(1);
    expect(consecutiveBulletIndex(siblings, '4')).toBe(1);
  });
});
