import { getAppDb } from '@/src/database';
import * as notesDb from '@/src/database/app/notes';
import { useBasketStore, type BasketItem } from '@/src/features/study/basketStore';
import { useNoteUiStore } from '@/src/features/notes/noteUiStore';
import { useNotesStore } from '@/src/features/notes/store';
import type { Block, EditorDocument } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import { formatReference } from '@/src/utils/bookNames';

export type GrainMode = 'verses' | 'finding';

export type InsertResult = {
  noteId: string;
  noteTitle: string;
  insertedBlockIds: string[];
  createdNote: boolean;
  previousContent: EditorDocument;
};

function findingLine(item: BasketItem): string | null {
  const s = item.source;
  if (!s) return null;
  const parts: string[] = [];
  if (s.lemma) parts.push(s.lemma);
  if (s.transliteration) parts.push(s.transliteration);
  if (s.strongsNumber) parts.push(s.strongsNumber);
  if (s.count != null) parts.push(`${s.count}×`);
  if (s.englishQuery && !parts.length) parts.push(`“${s.englishQuery}”`);
  return parts.length ? parts.join(' · ') : null;
}

export function buildBlocksFromBasket(opts: {
  items: BasketItem[];
  commentary?: string;
  grain: GrainMode;
}): Block[] {
  const blocks: Block[] = [];
  const commentary = opts.commentary?.trim();
  if (commentary) {
    blocks.push({ id: createBlockId(), type: 'quote', text: commentary });
  }

  for (const item of opts.items) {
    if (opts.grain === 'finding') {
      const line = findingLine(item);
      if (line) {
        blocks.push({ id: createBlockId(), type: 'paragraph', text: line });
      }
    }
    const label = formatReference(item.ref.bookId, item.ref.chapter, item.ref.verse);
    const id = createBlockId();
    blocks.push({
      id,
      type: 'scripture',
      refId: createBlockId(),
      label,
    });
  }
  return blocks;
}

/**
 * Append basket blocks to a destination note via the existing document /
 * note_references sync path. Returns undo metadata.
 */
export async function insertBasketIntoNote(opts: {
  noteId?: string | null;
  createNew?: { title: string; folderId?: string | null };
  commentary?: string;
  grain: GrainMode;
  /** When inserting into the currently open editor, apply blocks in-memory instead. */
  liveDocument?: EditorDocument | null;
  onLiveAppend?: (blocks: Block[]) => void;
}): Promise<InsertResult | null> {
  const items = useBasketStore.getState().items;
  if (!items.length) return null;

  const blocks = buildBlocksFromBasket({
    items,
    commentary: opts.commentary,
    grain: opts.grain,
  });
  if (!blocks.length) return null;

  const result = await insertBlocksIntoNote({ ...opts, blocks });
  if (result) useBasketStore.getState().clear();
  return result;
}

/**
 * Append blocks to a destination note and return undo metadata.
 *
 * The shared core behind both the study basket and transcript insertion —
 * one place that knows how to create-or-append, keep the live editor in sync,
 * and hand back enough state to reverse the whole thing.
 *
 * Everything lands in a single note update rather than block-by-block, so a
 * 40-minute sermon transcript is one write, not four hundred.
 */
export async function insertBlocksIntoNote(opts: {
  blocks: Block[];
  noteId?: string | null;
  createNew?: { title: string; folderId?: string | null };
  liveDocument?: EditorDocument | null;
  onLiveAppend?: (blocks: Block[]) => void;
}): Promise<InsertResult | null> {
  const { blocks } = opts;
  if (!blocks.length) return null;

  const db = await getAppDb();
  let noteId = opts.noteId ?? useNoteUiStore.getState().currentNoteId;
  let createdNote = false;
  let noteTitle = 'Untitled';

  if (opts.createNew) {
    const note = await notesDb.createNote(db, {
      title: opts.createNew.title || 'Study notes',
      folderId: opts.createNew.folderId ?? null,
      content: { version: 1, blocks },
    });
    noteId = note.id;
    noteTitle = note.title || 'Study notes';
    createdNote = true;
    useNoteUiStore.getState().setCurrentNoteId(note.id);
    await useNotesStore.getState().loadNotes();
    return {
      noteId: note.id,
      noteTitle,
      insertedBlockIds: blocks.map((b) => b.id),
      createdNote: true,
      previousContent: { version: 1, blocks: [{ id: createBlockId(), type: 'paragraph', text: '' }] },
    };
  }

  if (!noteId) return null;

  // Live editor path — keep UI in sync without a double-write race.
  if (opts.liveDocument && opts.onLiveAppend && noteId === useNotesStore.getState().activeNote?.id) {
    const previousContent = opts.liveDocument;
    opts.onLiveAppend(blocks);
    const note = useNotesStore.getState().activeNote;
    noteTitle = note?.title || 'Untitled';
    return {
      noteId,
      noteTitle,
      insertedBlockIds: blocks.map((b) => b.id),
      createdNote: false,
      previousContent,
    };
  }

  const existing = await notesDb.getNote(db, noteId);
  if (!existing) return null;
  const previousContent = existing.content;
  const nextContent: EditorDocument = {
    ...existing.content,
    blocks: [...existing.content.blocks, ...blocks],
  };
  await notesDb.updateNote(db, noteId, { content: nextContent });
  noteTitle = existing.title || 'Untitled';

  const active = useNotesStore.getState().activeNote;
  if (active?.id === noteId) {
    useNotesStore.setState({ activeNote: { ...active, content: nextContent } });
  }
  await useNotesStore.getState().loadNotes();

  return {
    noteId,
    noteTitle,
    insertedBlockIds: blocks.map((b) => b.id),
    createdNote,
    previousContent,
  };
}

export async function undoBasketInsert(result: InsertResult): Promise<void> {
  const db = await getAppDb();
  if (result.createdNote) {
    await notesDb.softDeleteNote(db, result.noteId);
    if (useNoteUiStore.getState().currentNoteId === result.noteId) {
      useNoteUiStore.getState().setCurrentNoteId(null);
    }
    await useNotesStore.getState().loadNotes();
    return;
  }
  await notesDb.updateNote(db, result.noteId, { content: result.previousContent });
  const active = useNotesStore.getState().activeNote;
  if (active?.id === result.noteId) {
    useNotesStore.setState({
      activeNote: { ...active, content: result.previousContent },
    });
  }
  await useNotesStore.getState().loadNotes();
}
