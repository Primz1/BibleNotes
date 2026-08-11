import type { Block, HeadingBlock, HeadingLevel } from '@/src/types/blocks';

export type { HeadingLevel };

/**
 * Heading sizes offered by the toolbar's long-press row. Kept small and
 * explicit — three levels is what a sermon outline actually needs.
 */
export const HEADING_LEVELS: { level: HeadingLevel; label: string; preview: string }[] = [
  { level: 1, label: 'Large heading', preview: 'H1' },
  { level: 2, label: 'Medium heading', preview: 'H2' },
  { level: 3, label: 'Small heading', preview: 'H3' },
];

export function getHeadingLevel(block: HeadingBlock): HeadingLevel {
  return block.level ?? 2;
}

export function isHeadingUnderlined(block: HeadingBlock): boolean {
  return block.underline === true;
}

/** Font size / line height per level, in the reading scale. */
export function headingTypeScale(level: HeadingLevel): { fontSize: number; lineHeight: number } {
  switch (level) {
    case 1:
      return { fontSize: 22, lineHeight: 28 };
    case 3:
      return { fontSize: 15, lineHeight: 21 };
    case 2:
    default:
      return { fontSize: 17, lineHeight: 22 };
  }
}

/** Only persist non-default fields, so existing notes stay untouched. */
export function headingBlockFields(
  level?: HeadingLevel,
  underline?: boolean
): Pick<HeadingBlock, 'level' | 'underline'> {
  const out = { level: level ?? 2 } as Pick<HeadingBlock, 'level' | 'underline'>;
  if (underline) out.underline = true;
  return out;
}

/** Markdown prefix for export (`#`, `##`, `###`). */
export function headingMarkdownPrefix(block: Block): string {
  if (block.type !== 'heading') return '##';
  return '#'.repeat(getHeadingLevel(block));
}
