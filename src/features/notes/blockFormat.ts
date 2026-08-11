import type { Block } from '@/src/types/blocks';
import type { BlockInsertType, FormatOptions } from '@/src/features/notes/BlockToolbar';
import { DEFAULT_SCRIPTURE_LABEL } from '@/src/features/notes/blockInsertGuard';
import { bulletBlockFields, getBulletListStyle } from '@/src/features/notes/bulletListStyle';
import { headingBlockFields } from '@/src/features/notes/headingStyle';
import { parseReference } from '@/src/utils/parseReference';

function getBlockText(block: Block): string {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
      return block.text;
    case 'quote': {
      // Fold the attribution back in so converting or unwrapping a quote never
      // silently drops who said it.
      const who = (block.attribution ?? '').trim();
      if (!who) return block.text;
      return block.text ? `${block.text} — ${who}` : `— ${who}`;
    }
    case 'scripture':
      return block.note ?? '';
    case 'noteLink':
      return block.label;
    default:
      return '';
  }
}

function sourceTextForConvert(block: Block): string {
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
export function convertBlockToType(
  block: Block,
  kind: BlockInsertType,
  opts?: FormatOptions
): Block {
  const text = getBlockText(block);
  switch (kind) {
    case 'heading': {
      // An explicit pick wins; otherwise keep whatever the block already had.
      const level = opts?.headingLevel ?? (block.type === 'heading' ? block.level : 2);
      const underline =
        opts?.underline ?? (block.type === 'heading' ? block.underline : undefined);
      return {
        id: block.id,
        type: 'heading',
        text,
        ...headingBlockFields(level, underline),
      };
    }
    case 'bullet': {
      const listStyle =
        opts?.listStyle ??
        (block.type === 'bullet' ? getBulletListStyle(block) : 'disc');
      return {
        id: block.id,
        type: 'bullet',
        text,
        ...bulletBlockFields(listStyle),
      };
    }
    case 'checklist':
      return {
        id: block.id,
        type: 'checklist',
        text,
        checked: block.type === 'checklist' ? block.checked : false,
      };
    case 'quote':
      return { id: block.id, type: 'quote', text };
    case 'scripture': {
      const raw = sourceTextForConvert(block).trim();
      const parsed = parseReference(raw);
      if (parsed) {
        return {
          id: block.id,
          type: 'scripture',
          refId: block.type === 'scripture' ? block.refId : block.id,
          label: parsed.label,
          note: block.type === 'scripture' ? block.note ?? '' : '',
        };
      }
      return {
        id: block.id,
        type: 'scripture',
        refId: block.type === 'scripture' ? block.refId : block.id,
        label:
          block.type === 'scripture' && (block.label ?? '').trim()
            ? block.label
            : DEFAULT_SCRIPTURE_LABEL,
        note: block.type === 'scripture' ? block.note ?? text : text,
      };
    }
    case 'noteLink':
      return {
        id: block.id,
        type: 'noteLink',
        targetId: block.type === 'noteLink' ? block.targetId : '',
        label: text,
      };
  }
}

/** Bullet / checklist / heading / quote / noteLink — list-style Enter. */
export function isFormattedLine(block: Block): boolean {
  switch (block.type) {
    case 'heading':
    case 'bullet':
    case 'checklist':
    case 'quote':
    case 'noteLink':
      return true;
    default:
      return false;
  }
}

export function parseEnterSplit(text: string): { before: string; after: string } | null {
  const i = text.indexOf('\n');
  if (i < 0) return null;
  return { before: text.slice(0, i), after: text.slice(i + 1) };
}

/** Ends on a full stop — allows a trailing quote mark or bracket. */
export function endsSentence(text: string): boolean {
  return /[.!?][)\]"'”’»]*$/.test(text.trimEnd());
}

/** Same-type clone (checklist unchecked). `text` defaults to empty. */
export function createSameType(block: Block, id: string, text = ''): Block | null {
  switch (block.type) {
    case 'heading':
      return { id, type: 'heading', text, ...headingBlockFields(block.level, block.underline) };
    case 'bullet':
      return {
        id,
        type: 'bullet',
        text,
        ...bulletBlockFields(getBulletListStyle(block)),
      };
    case 'checklist':
      return { id, type: 'checklist', text, checked: false };
    case 'quote':
      return { id, type: 'quote', text };
    case 'noteLink':
      return { id, type: 'noteLink', targetId: '', label: text };
    default:
      return null;
  }
}

export type FormatEnterPlan =
  | { kind: 'unwrap' }
  /** Caret at start — empty same-type above; current keeps `text`. */
  | { kind: 'insertAbove'; text: string }
  /** Mid or end — same-type split: `before` stays, `after` on new block below. */
  | { kind: 'split'; before: string; after: string }
  /**
   * Quote finished on a full stop — leave the quote and start a plain line
   * below. A quote is one thought, not a list, so Enter ends it rather than
   * opening another quote the way a bullet continues its list.
   */
  | { kind: 'exitToParagraph'; text: string };

/**
 * Enter on a formatted line (from `\n` in onChangeText):
 * 1. Empty → unwrap to paragraph
 * 2. Caret at start → empty same-type above
 * 3. Mid/end → two same-type blocks
 * Null when not a format block or no newline.
 */
export function planFormatEnter(
  block: Block,
  textWithNewline: string
): FormatEnterPlan | null {
  if (!isFormattedLine(block)) return null;
  const split = parseEnterSplit(textWithNewline);
  if (!split) return null;
  if (!split.before && !split.after) return { kind: 'unwrap' };
  if (!split.before) return { kind: 'insertAbove', text: split.after };
  if (block.type === 'quote' && !split.after && endsSentence(split.before)) {
    return { kind: 'exitToParagraph', text: split.before };
  }
  return { kind: 'split', before: split.before, after: split.after };
}

/**
 * Enter via submit (no newline inserted) — same rules using caret in `text`.
 */
export function planFormatEnterAtCaret(
  block: Block,
  text: string,
  caret: number
): FormatEnterPlan | null {
  if (!isFormattedLine(block)) return null;
  const c = Math.max(0, Math.min(caret, text.length));
  const before = text.slice(0, c);
  const after = text.slice(c);
  if (!before && !after) return { kind: 'unwrap' };
  if (!before) return { kind: 'insertAbove', text: after };
  if (block.type === 'quote' && !after && endsSentence(before)) {
    return { kind: 'exitToParagraph', text: before };
  }
  return { kind: 'split', before, after };
}

/**
 * Strip heading / bullet / quote / etc. back to a plain paragraph.
 * Returns null when the block is already a paragraph (or not text-capable).
 */
export function unwrapToParagraph(block: Block): Block | null {
  switch (block.type) {
    case 'heading':
    case 'bullet':
    case 'checklist':
    case 'quote':
    case 'noteLink':
      return { id: block.id, type: 'paragraph', text: getBlockText(block) };
    case 'scripture': {
      // Prefer the note line; fall back to the reference so text isn't lost.
      const note = (block.note ?? '').trim();
      return {
        id: block.id,
        type: 'paragraph',
        text: note || block.label || '',
      };
    }
    default:
      return null;
  }
}
