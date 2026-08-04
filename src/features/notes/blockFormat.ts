import type { Block } from '@/src/types/blocks';
import type { BlockInsertType } from '@/src/features/notes/BlockToolbar';
import { DEFAULT_SCRIPTURE_LABEL } from '@/src/features/notes/blockInsertGuard';

function getBlockText(block: Block): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
    case 'quote':
      return block.text;
    case 'scripture':
      return block.label ?? '';
    case 'noteLink':
      return block.label;
    default:
      return '';
  }
}

/** Keep text/label; change block kind. Same id so focus/refs survive. */
export function convertBlockToType(block: Block, kind: BlockInsertType): Block {
  const text = getBlockText(block);
  switch (kind) {
    case 'heading':
      return {
        id: block.id,
        type: 'heading',
        level: block.type === 'heading' ? block.level : 2,
        text,
      };
    case 'bullet':
      return { id: block.id, type: 'bullet', text };
    case 'checklist':
      return {
        id: block.id,
        type: 'checklist',
        text,
        checked: block.type === 'checklist' ? block.checked : false,
      };
    case 'quote':
      return { id: block.id, type: 'quote', text };
    case 'scripture':
      return {
        id: block.id,
        type: 'scripture',
        refId: block.type === 'scripture' ? block.refId : block.id,
        label: text.trim() || DEFAULT_SCRIPTURE_LABEL,
      };
    case 'noteLink':
      return {
        id: block.id,
        type: 'noteLink',
        targetId: block.type === 'noteLink' ? block.targetId : '',
        label: text,
      };
  }
}
