import type { Block } from '@/src/types/blocks';
import { parseReference } from '@/src/utils/parseReference';

/** True when two scripture labels point at the same passage. */
export function sameScriptureRef(a: string | undefined, b: string | undefined): boolean {
  const left = (a ?? '').trim();
  const right = (b ?? '').trim();
  if (!left || !right) return false;
  const pa = parseReference(left);
  const pb = parseReference(right);
  if (pa && pb) {
    return (
      pa.bookId === pb.bookId &&
      pa.chapter === pb.chapter &&
      pa.verseStart === pb.verseStart &&
      (pa.verseEnd ?? pa.verseStart) === (pb.verseEnd ?? pb.verseStart)
    );
  }
  return left.toLowerCase() === right.toLowerCase();
}

export function noteHasScriptureRef(blocks: Block[], label: string): boolean {
  for (const b of blocks) {
    if (b.type === 'scripture' && sameScriptureRef(b.label, label)) return true;
    if (b.type === 'section' && noteHasScriptureRef(b.children, label)) return true;
  }
  return false;
}
