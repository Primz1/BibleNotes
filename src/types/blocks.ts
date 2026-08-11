export type HeadingLevel = 1 | 2 | 3;

export type HeadingBlock = {
  id: string;
  type: 'heading';
  level: HeadingLevel;
  text: string;
  /** Rule under the heading — long-press H to toggle. */
  underline?: boolean;
};

export type ParagraphBlock = {
  id: string;
  type: 'paragraph';
  text: string;
};

export type BulletListStyle = 'disc' | 'dash' | 'asterisk' | 'number' | 'letter';

export type BulletBlock = {
  id: string;
  type: 'bullet';
  text: string;
  /** Visual list marker. Omit or `disc` = classic • bullet. */
  listStyle?: BulletListStyle;
};

export type ChecklistBlock = {
  id: string;
  type: 'checklist';
  text: string;
  checked: boolean;
};

export type QuoteBlock = {
  id: string;
  type: 'quote';
  text: string;
  /** Who said it. Optional — the line only persists once it's filled in. */
  attribution?: string;
};

export type ScriptureBlock = {
  id: string;
  type: 'scripture';
  refId: string;
  /** Canonical reference label, e.g. "John 3:16" — not freeform notes. */
  label?: string;
  /** Optional note written above the verse card; does not change the reference. */
  note?: string;
};

export type NoteLinkBlock = {
  id: string;
  type: 'noteLink';
  targetId: string;
  label: string;
};

export type AudioBlock = {
  id: string;
  type: 'audio';
  attachmentId: string;
  label?: string;
};

export type SectionBlock = {
  id: string;
  type: 'section';
  title: string;
  collapsed: boolean;
  children: Block[];
};

export type Block =
  | HeadingBlock
  | ParagraphBlock
  | BulletBlock
  | ChecklistBlock
  | QuoteBlock
  | ScriptureBlock
  | NoteLinkBlock
  | AudioBlock
  | SectionBlock;

export type EditorDocument = {
  version: 1;
  blocks: Block[];
};

export function emptyDocument(): EditorDocument {
  return {
    version: 1,
    blocks: [{ id: createLocalId(), type: 'paragraph', text: '' }],
  };
}

function createLocalId(): string {
  return `b_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function createBlockId(): string {
  return createLocalId();
}
