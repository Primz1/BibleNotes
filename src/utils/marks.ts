import type { Mark } from '@/src/types/blocks';

/** A run of text carrying at most one mark — what rendering walks over. */
export type Segment = {
  text: string;
  mark: Mark | null;
};

/** Drop empty/backwards ranges, clamp to the text, and order by start. */
export function normalizeMarks(marks: Mark[], textLength: number): Mark[] {
  return marks
    .map((m) => ({
      ...m,
      start: Math.max(0, Math.min(m.start, textLength)),
      end: Math.max(0, Math.min(m.end, textLength)),
    }))
    .filter((m) => m.end > m.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/**
 * Move marks across a text edit, dropping any the edit ran through.
 *
 * This is the rule that makes a marked verse feel like text rather than a
 * widget: type or backspace *inside* the reference and the mark goes with it,
 * leaving plain characters behind. Edits before it slide it along; edits after
 * it leave it alone.
 *
 * The edit is inferred from the common prefix and suffix of the two strings,
 * which is exact for the single-run insert or delete a keypress produces and
 * safely conservative for anything larger (a bigger changed region can only
 * drop more marks, never move one to the wrong place).
 */
export function remapMarks(marks: Mark[] | undefined, prev: string, next: string): Mark[] {
  if (!marks?.length) return [];
  if (prev === next) return normalizeMarks(marks, next.length);

  const max = Math.min(prev.length, next.length);

  let prefix = 0;
  while (prefix < max && prev[prefix] === next[prefix]) prefix++;

  let suffix = 0;
  while (
    suffix < max - prefix &&
    prev[prev.length - 1 - suffix] === next[next.length - 1 - suffix]
  ) {
    suffix++;
  }

  const changedEnd = prev.length - suffix; // end of the changed region, in `prev`
  const delta = next.length - prev.length;

  const moved: Mark[] = [];
  for (const mark of marks) {
    // Entirely before the edit — untouched.
    if (mark.end <= prefix) {
      moved.push(mark);
      continue;
    }
    // Entirely after the edit — slides by the length change.
    if (mark.start >= changedEnd) {
      moved.push({ ...mark, start: mark.start + delta, end: mark.end + delta });
      continue;
    }
    // The edit landed inside the mark: it is no longer the text it described.
    // Dropping it is what "not permanent" means.
  }

  return normalizeMarks(moved, next.length);
}

/**
 * Split text into ordered runs, one per mark plus the gaps between them.
 *
 * Text with no marks yields a single segment — the fast path every unmarked
 * line takes, so ordinary paragraphs never pay for this.
 */
export function toSegments(text: string, marks?: Mark[]): Segment[] {
  const clean = normalizeMarks(marks ?? [], text.length);
  if (!clean.length) return [{ text, mark: null }];

  const segments: Segment[] = [];
  let cursor = 0;

  for (const mark of clean) {
    // Overlapping marks of different types aren't representable as a flat run
    // list; the first one wins and the later one is skipped rather than
    // producing a backwards slice.
    if (mark.start < cursor) continue;
    if (mark.start > cursor) {
      segments.push({ text: text.slice(cursor, mark.start), mark: null });
    }
    segments.push({ text: text.slice(mark.start, mark.end), mark });
    cursor = mark.end;
  }

  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), mark: null });
  }

  return segments;
}

/** Add a mark, replacing any existing mark of the same type over that span. */
export function addMark(marks: Mark[] | undefined, mark: Mark, textLength: number): Mark[] {
  const kept = (marks ?? []).filter(
    (m) => m.type !== mark.type || m.end <= mark.start || m.start >= mark.end
  );
  return normalizeMarks([...kept, mark], textLength);
}

/** Remove marks of `type` that overlap the span. */
export function removeMarksIn(
  marks: Mark[] | undefined,
  type: Mark['type'],
  start: number,
  end: number
): Mark[] {
  return (marks ?? []).filter((m) => m.type !== type || m.end <= start || m.start >= end);
}

/** The mark of `type` covering the caret, if any. */
export function markAt(
  marks: Mark[] | undefined,
  type: Mark['type'],
  caret: number
): Mark | null {
  return (marks ?? []).find((m) => m.type === type && caret >= m.start && caret <= m.end) ?? null;
}
