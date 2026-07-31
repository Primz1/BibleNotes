import type { Block, EditorDocument } from '@/src/types/blocks';

export function flattenBlocks(blocks: Block[]): string {
  const parts: string[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case 'heading':
      case 'paragraph':
      case 'bullet':
      case 'checklist':
      case 'quote':
        if (block.text.trim()) parts.push(block.text.trim());
        break;
      case 'scripture':
        if (block.label) parts.push(block.label);
        break;
      case 'noteLink':
        if (block.label) parts.push(block.label);
        break;
      case 'audio':
        if (block.label) parts.push(block.label);
        break;
      case 'section':
        if (block.title.trim()) parts.push(block.title.trim());
        parts.push(flattenBlocks(block.children));
        break;
    }
  }

  return parts.filter(Boolean).join('\n');
}

export function documentToPlainText(doc: EditorDocument): string {
  return flattenBlocks(doc.blocks);
}

export function serializeDocument(doc: EditorDocument): string {
  return JSON.stringify(doc);
}

export function parseDocument(raw: string): EditorDocument {
  if (!raw) {
    return { version: 1, blocks: [] };
  }
  try {
    const parsed = JSON.parse(raw) as EditorDocument;
    if (!parsed || !Array.isArray(parsed.blocks)) {
      return { version: 1, blocks: [] };
    }
    return { version: 1, blocks: parsed.blocks };
  } catch {
    return {
      version: 1,
      blocks: [{ id: 'legacy', type: 'paragraph', text: raw }],
    };
  }
}

/** Extract scripture-like labels from plain text for list preview chips. */
export function extractPreviewRefs(plainText: string): string[] {
  const pattern =
    /\b(?:[1-3]\s?)?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalm|Psalms|Proverbs|Ecclesiastes|Song|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation|Gen|Ex|Lev|Num|Deut|Josh|Judg|Ps|Prov|Eccl|Isa|Jer|Ezek|Dan|Hos|Matt|Mk|Lk|Jn|Rom|Cor|Gal|Eph|Phil|Col|Thess|Tim|Heb|Rev|Jn)\.?\s+\d+(?::\d+(?:-\d+)?)?/gi;
  const matches = plainText.match(pattern) ?? [];
  const unique: string[] = [];
  for (const m of matches) {
    const cleaned = m.replace(/\s+/g, ' ').trim();
    if (!unique.includes(cleaned)) unique.push(cleaned);
    if (unique.length >= 2) break;
  }
  return unique;
}
