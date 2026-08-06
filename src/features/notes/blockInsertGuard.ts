import type { Block } from '@/src/types/blocks';
import type { BlockInsertType } from '@/src/features/notes/BlockToolbar';

/**
 * Empty label = unused scripture insert. Never default to a specific verse
 * (e.g. John 3:16) — every user picks their own reference.
 */
export const DEFAULT_SCRIPTURE_LABEL = '';

function walkBlocks(blocks: Block[], visit: (b: Block) => void): void {
  for (const b of blocks) {
    visit(b);
    if (b.type === 'section') walkBlocks(b.children, visit);
  }
}

/** True when a toolbar-created block still has no real content. */
export function isUnusedInsertableBlock(block: Block): boolean {
  switch (block.type) {
    case 'heading':
    case 'bullet':
    case 'paragraph':
      return !block.text.trim();
    case 'quote':
      // An attribution alone still counts as content — don't prune it away.
      return !block.text.trim() && !(block.attribution ?? '').trim();
    case 'checklist':
      return !block.text.trim();
    case 'scripture':
      return !(block.label ?? '').trim() && !(block.note ?? '').trim();
    case 'noteLink':
      return !block.label.trim();
    default:
      return false;
  }
}

/**
 * Insertable blocks that should be pruned when left empty (blur / backspace).
 * Empty paragraphs stay — they’re the normal writing surface.
 */
export function isAutoCleanableUnusedBlock(block: Block): boolean {
  switch (block.type) {
    case 'heading':
    case 'bullet':
    case 'checklist':
    case 'quote':
    case 'scripture':
    case 'noteLink':
      return isUnusedInsertableBlock(block);
    default:
      return false;
  }
}

/** Block another insert of this kind while an unused one of the same kind exists. */
export function canInsertBlockType(blocks: Block[], kind: BlockInsertType): boolean {
  let blocked = false;
  walkBlocks(blocks, (b) => {
    if (blocked) return;
    if (b.type === kind && isUnusedInsertableBlock(b)) blocked = true;
  });
  return !blocked;
}
