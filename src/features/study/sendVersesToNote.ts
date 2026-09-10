import { insertBlocksIntoNote, type InsertResult } from '@/src/features/study/insertBasket';
import { createBlockId, type Block } from '@/src/types/blocks';
import { formatReference } from '@/src/utils/bookNames';

export type VerseRef = { bookId: number; chapter: number; verse: number };

/**
 * Send verse references straight to a note, skipping the study basket.
 *
 * The basket is the right tool for gathering a set across several searches
 * before writing them up. It is the wrong one for the far commoner case of
 * finding a verse while reading and wanting to keep just that — which, before
 * this, was only possible from inside a note's split view.
 *
 * Destination follows the same rule as every other capture path: the note you
 * last had open. A new note is created only when there is none, so reading
 * straight through does not leave a trail of one-verse notes behind you.
 *
 * Returns undo metadata, or null when nothing was written.
 */
export async function sendVersesToNote(
  refs: VerseRef[],
  fallbackTitle: string
): Promise<InsertResult | null> {
  if (!refs.length) return null;

  const build = (): Block[] =>
    refs.map((ref) => ({
      id: createBlockId(),
      type: 'scripture',
      refId: createBlockId(),
      label: formatReference(ref.bookId, ref.chapter, ref.verse),
    }));

  // Blocks are rebuilt for the second attempt rather than reused: the ids in
  // the first set may already have been written, and reusing them would make
  // the undo record point at blocks that are not the ones on the page.
  const existing = await insertBlocksIntoNote({ blocks: build() });
  if (existing) return existing;

  return insertBlocksIntoNote({
    blocks: build(),
    createNew: { title: fallbackTitle || 'Verses' },
  });
}
