import type { Block, BulletBlock, BulletListStyle } from '@/src/types/blocks';

export type { BulletListStyle };

export const BULLET_LIST_STYLES: {
  id: BulletListStyle;
  label: string;
  preview: string;
}[] = [
  { id: 'disc', label: 'Bullets', preview: '•' },
  { id: 'dash', label: 'Dashes', preview: '–' },
  { id: 'asterisk', label: 'Asterisks', preview: '*' },
  { id: 'number', label: 'Numbers', preview: '1.' },
  { id: 'letter', label: 'Letters', preview: 'a.' },
];

export function getBulletListStyle(block: BulletBlock): BulletListStyle {
  return block.listStyle ?? 'disc';
}

/** 1-based index within a consecutive run of the same list style among siblings. */
export function consecutiveBulletIndex(siblings: Block[], blockId: string): number {
  const i = siblings.findIndex((b) => b.id === blockId);
  if (i < 0) return 1;
  const block = siblings[i];
  if (block.type !== 'bullet') return 1;
  const style = getBulletListStyle(block);
  let count = 0;
  for (let j = i; j >= 0; j--) {
    const b = siblings[j];
    if (b.type !== 'bullet' || getBulletListStyle(b) !== style) break;
    count += 1;
  }
  return count;
}

export function bulletMarkerLabel(style: BulletListStyle, index1Based: number): string {
  switch (style) {
    case 'disc':
      return '•';
    case 'dash':
      return '–';
    case 'asterisk':
      return '*';
    case 'number':
      return `${index1Based}.`;
    case 'letter': {
      let n = index1Based;
      let s = '';
      while (n > 0) {
        n -= 1;
        s = String.fromCharCode(97 + (n % 26)) + s;
        n = Math.floor(n / 26);
      }
      return `${s}.`;
    }
  }
}

export function bulletBlockFields(listStyle?: BulletListStyle): Pick<BulletBlock, 'listStyle'> {
  if (!listStyle || listStyle === 'disc') return {};
  return { listStyle };
}
