import { create } from 'zustand';
import * as Sentry from '@sentry/react-native';

import { getAppDb } from '@/src/database';
import * as notesDb from '@/src/database/app/notes';
import type { EditorDocument } from '@/src/types/blocks';
import type { Note, NoteListItem, NoteTemplate } from '@/src/types/models';
import { extractPreviewRefs } from '@/src/utils/plainText';
import { userFacingError } from '@/src/utils/userFacingError';

type NotesState = {
  notes: NoteListItem[];
  activeNote: Note | null;
  loading: boolean;
  saving: boolean;
  saved: boolean;
  error: string | null;
  filterFolderId: string | null;
  filterTagId: string | null;
  favoritesOnly: boolean;
  loadNotes: () => Promise<void>;
  setFilterFolder: (folderId: string | null) => void;
  setFilterTag: (tagId: string | null) => void;
  setFavoritesOnly: (value: boolean) => void;
  openNote: (id: string) => Promise<Note | null>;
  createNote: (opts?: {
    folderId?: string | null;
    template?: NoteTemplate;
    content?: EditorDocument;
  }) => Promise<Note>;
  saveActiveNote: (patch: {
    title?: string;
    speaker?: string;
    content?: EditorDocument;
    favorite?: boolean;
    folderId?: string | null;
    tagNames?: string[];
  }) => Promise<void>;
  toggleFavorite: (id: string, favorite: boolean) => Promise<void>;
  renameNote: (id: string, title: string) => Promise<void>;
  duplicateNote: (id: string) => Promise<Note | null>;
  moveNote: (id: string, folderId: string | null) => Promise<void>;
  deleteNote: (id: string) => Promise<void>;
  clearActiveNote: () => void;
};

function mergeNoteIntoList(notes: NoteListItem[], note: Note): NoteListItem[] {
  const index = notes.findIndex((item) => item.id === note.id);
  if (index < 0) return notes;

  const current = notes[index];
  const next: NoteListItem = {
    ...current,
    title: note.title || 'Untitled',
    plainText: note.plainText,
    folderId: note.folderId,
    template: note.template,
    favorite: note.favorite,
    speaker: note.speaker,
    updatedAt: note.updatedAt,
    tags: note.tags ?? current.tags,
    previewRefs: extractPreviewRefs(note.plainText),
  };

  const merged = [...notes];
  merged[index] = next;
  return merged.sort((a, b) => {
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export const useNotesStore = create<NotesState>((set, get) => ({
  notes: [],
  activeNote: null,
  loading: false,
  saving: false,
  saved: true,
  error: null,
  filterFolderId: null,
  filterTagId: null,
  favoritesOnly: false,

  setFilterFolder: (folderId) => {
    set({ filterFolderId: folderId, filterTagId: null, favoritesOnly: false });
    void get().loadNotes();
  },

  setFilterTag: (tagId) => {
    set({ filterTagId: tagId, filterFolderId: null, favoritesOnly: false });
    void get().loadNotes();
  },

  setFavoritesOnly: (value) => {
    set({ favoritesOnly: value, filterFolderId: null, filterTagId: null });
    void get().loadNotes();
  },

  loadNotes: async () => {
    set({ loading: true, error: null });
    try {
      const db = await getAppDb();
      const { filterFolderId, filterTagId, favoritesOnly } = get();
      const notes = await notesDb.listNotes(db, {
        folderId: filterFolderId,
        tagId: filterTagId,
        favoritesOnly,
      });
      set({ notes, loading: false, error: null });
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      set({ loading: false, error: userFacingError(e, 'Couldn’t load your notes.') });
    }
  },

  openNote: async (id) => {
    const db = await getAppDb();
    const note = await notesDb.getNote(db, id);
    set({ activeNote: note, saved: true });
    return note;
  },

  createNote: async (opts = {}) => {
    const db = await getAppDb();
    const note = await notesDb.createNote(db, {
      folderId: opts.folderId ?? get().filterFolderId,
      template: opts.template ?? null,
      content: opts.content,
    });
    set({ activeNote: note, saved: true });
    await get().loadNotes();
    return note;
  },

  saveActiveNote: async (patch) => {
    const active = get().activeNote;
    if (!active) return;

    set({ saving: true, saved: false });
    const db = await getAppDb();
    const updated = await notesDb.updateNote(db, active.id, patch);
    if (patch.tagNames) {
      await notesDb.setNoteTags(db, active.id, patch.tagNames);
    }
    const refreshed = patch.tagNames && updated ? await notesDb.getNote(db, active.id) : updated;
    set((state) => ({
      activeNote: refreshed,
      saving: false,
      saved: true,
      notes: refreshed ? mergeNoteIntoList(state.notes, refreshed) : state.notes,
    }));

    // Structural changes can move the note in or out of the current filter;
    // ordinary autosaves only need the visible row refreshed in memory.
    if (
      patch.favorite !== undefined ||
      patch.folderId !== undefined ||
      patch.tagNames !== undefined
    ) {
      await get().loadNotes();
    }
  },

  toggleFavorite: async (id, favorite) => {
    const db = await getAppDb();
    await notesDb.updateNote(db, id, { favorite });
    await get().loadNotes();
    const active = get().activeNote;
    if (active?.id === id) {
      set({ activeNote: { ...active, favorite } });
    }
  },

  renameNote: async (id, title) => {
    const db = await getAppDb();
    const updated = await notesDb.updateNote(db, id, { title });
    const active = get().activeNote;
    if (active?.id === id && updated) {
      set({ activeNote: { ...active, title: updated.title } });
    }
    await get().loadNotes();
  },

  duplicateNote: async (id) => {
    const db = await getAppDb();
    const note = await notesDb.duplicateNote(db, id);
    await get().loadNotes();
    return note;
  },

  moveNote: async (id, folderId) => {
    const db = await getAppDb();
    const updated = await notesDb.updateNote(db, id, { folderId });
    const active = get().activeNote;
    if (active?.id === id && updated) {
      set({ activeNote: { ...active, folderId: updated.folderId } });
    }
    await get().loadNotes();
  },

  deleteNote: async (id) => {
    const db = await getAppDb();
    await notesDb.softDeleteNote(db, id);
    if (get().activeNote?.id === id) set({ activeNote: null });
    await get().loadNotes();
  },

  clearActiveNote: () => set({ activeNote: null, saved: true }),
}));
