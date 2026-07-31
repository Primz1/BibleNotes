import type { EditorDocument, Block } from '@/src/types/blocks';
import { formatReference, getBookById } from '@/src/utils/bookNames';

function flatten(blocks: Block[], lines: string[], depth = 0) {
  const pad = '  '.repeat(depth);
  for (const b of blocks) {
    switch (b.type) {
      case 'heading':
        lines.push(`${'#'.repeat(b.level)} ${b.text}`);
        break;
      case 'paragraph':
        lines.push(b.text);
        break;
      case 'bullet':
        lines.push(`${pad}- ${b.text}`);
        break;
      case 'checklist':
        lines.push(`${pad}- [${b.checked ? 'x' : ' '}] ${b.text}`);
        break;
      case 'quote':
        lines.push(`> ${b.text}`);
        break;
      case 'scripture':
        lines.push(`> **${b.label ?? 'Scripture'}**`);
        break;
      case 'noteLink':
        lines.push(`[${b.label}](${b.targetId})`);
        break;
      case 'audio':
        lines.push(`*[Audio: ${b.label ?? 'recording'}]*`);
        break;
      case 'section':
        lines.push(`## ${b.title}`);
        flatten(b.children, lines, depth + 1);
        break;
    }
    lines.push('');
  }
}

export function documentToMarkdown(title: string, doc: EditorDocument): string {
  const lines = [`# ${title || 'Untitled'}`, ''];
  flatten(doc.blocks, lines);
  return lines.join('\n').trim() + '\n';
}

export function documentToHtml(title: string, doc: EditorDocument): string {
  const mdish: string[] = [];
  const walk = (blocks: Block[]) => {
    for (const b of blocks) {
      switch (b.type) {
        case 'heading':
          mdish.push(`<h${b.level}>${escapeHtml(b.text)}</h${b.level}>`);
          break;
        case 'paragraph':
          mdish.push(`<p style="font-family: Georgia, serif; line-height:1.65">${escapeHtml(b.text)}</p>`);
          break;
        case 'bullet':
          mdish.push(`<p>• ${escapeHtml(b.text)}</p>`);
          break;
        case 'checklist':
          mdish.push(`<p>${b.checked ? '☑' : '☐'} ${escapeHtml(b.text)}</p>`);
          break;
        case 'quote':
          mdish.push(
            `<blockquote style="border-left:2px solid #E7E2D9;padding-left:12px;color:#6B6259">${escapeHtml(b.text)}</blockquote>`
          );
          break;
        case 'scripture':
          mdish.push(
            `<p style="color:#9B2C2C;font-weight:600;border-left:2px solid #9B2C2C;padding-left:12px">${escapeHtml(b.label ?? '')}</p>`
          );
          break;
        case 'noteLink':
          mdish.push(`<p>⟦${escapeHtml(b.label)}⟧</p>`);
          break;
        case 'audio':
          mdish.push(`<p><em>Audio: ${escapeHtml(b.label ?? 'recording')}</em></p>`);
          break;
        case 'section':
          mdish.push(`<h3>${escapeHtml(b.title)}</h3>`);
          walk(b.children);
          break;
      }
    }
  };
  walk(doc.blocks);
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title></head><body style="padding:24px;background:#F9F7F3;color:#1A1613"><h1 style="font-family: system-ui">${escapeHtml(title || 'Untitled')}</h1>${mdish.join('')}</body></html>`;
}

function escapeHtml(s: string) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function verseLabel(bookId: number, chapter: number, verse: number) {
  return formatReference(bookId, chapter, verse);
}

void getBookById;
