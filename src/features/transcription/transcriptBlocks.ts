import type { Block } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import type { DetectedReference } from './detectReferences';

/**
 * Turn a transcript into editable note blocks.
 *
 * The old flow made the user tick lines before anything reached the note. Now
 * the whole transcript goes in and gets edited in the editor, where the block
 * tools already work — so the segmentation here matters: one giant text block
 * would break Enter, backspace, list formatting and every other editor
 * behaviour the user expects.
 */

/** Sentences per paragraph. Roughly a spoken thought; keeps blocks editable. */
export const SENTENCES_PER_PARAGRAPH = 3;

type Segment = { text: string; start: number; end: number };

function sentenceSegments(transcript: string): Segment[] {
  const out: Segment[] = [];
  let start = 0;
  for (let i = 0; i < transcript.length; i++) {
    const ch = transcript[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    const next = transcript[i + 1];
    if (next !== undefined && !/\s/.test(next)) continue;
    const text = transcript.slice(start, i + 1).trim();
    if (text) out.push({ text, start, end: i + 1 });
    start = i + 1;
  }
  const tail = transcript.slice(start).trim();
  if (tail) out.push({ text: tail, start, end: transcript.length });
  return out;
}

/**
 * Group sentences into paragraphs and drop ribbon verses in at the point the
 * reference was actually spoken, so the note reads in preaching order.
 *
 * Only `high` tier references are placed. Medium ones are offered as chips
 * afterwards, so nothing unconfirmed is written into the note.
 */
export function buildTranscriptBlocks(
  transcript: string,
  references: DetectedReference[] = []
): Block[] {
  const clean = (transcript ?? '').trim();
  if (!clean) return [];

  const segments = sentenceSegments(clean);
  if (segments.length === 0) return [];

  // Place at most one ribbon per reference, at the paragraph it falls in.
  const placeable = references
    .filter((r) => r.tier === 'high')
    .sort((a, b) => a.charRange[0] - b.charRange[0]);

  const blocks: Block[] = [];
  const emitted = new Set<string>();

  for (let i = 0; i < segments.length; i += SENTENCES_PER_PARAGRAPH) {
    const group = segments.slice(i, i + SENTENCES_PER_PARAGRAPH);
    const text = group.map((s) => s.text).join(' ').trim();
    if (!text) continue;

    blocks.push({ id: createBlockId(), type: 'paragraph', text });

    const from = group[0].start;
    const to = group[group.length - 1].end;
    for (const ref of placeable) {
      if (emitted.has(ref.label)) continue;
      const at = ref.charRange[0];
      if (at < from || at >= to) continue;
      emitted.add(ref.label);
      blocks.push({
        id: createBlockId(),
        type: 'scripture',
        refId: createBlockId(),
        label: ref.label,
      });
    }
  }

  // Anything whose range fell outside the text (recovered quotations carry no
  // offset) still belongs in the note — append rather than lose it.
  for (const ref of placeable) {
    if (emitted.has(ref.label)) continue;
    emitted.add(ref.label);
    blocks.push({
      id: createBlockId(),
      type: 'scripture',
      refId: createBlockId(),
      label: ref.label,
    });
  }

  return blocks;
}
