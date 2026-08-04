import type { EditorDocument } from './blocks';

export type NoteTemplate = 'sermon' | 'study' | 'prayer' | null;

export type Folder = {
  id: string;
  name: string;
  parentId: string | null;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
};

export type Tag = {
  id: string;
  name: string;
};

export type Note = {
  id: string;
  title: string;
  content: EditorDocument;
  plainText: string;
  folderId: string | null;
  template: NoteTemplate;
  favorite: boolean;
  /** Who delivered the sermon / led the study — shown in the note header. */
  speaker: string;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  tags?: Tag[];
};

export type NoteListItem = {
  id: string;
  title: string;
  plainText: string;
  folderId: string | null;
  folderName: string | null;
  template: NoteTemplate;
  favorite: boolean;
  speaker: string;
  createdAt: number;
  updatedAt: number;
  tags: Tag[];
  previewRefs: string[];
};

export type ThemePreference = 'light' | 'dark' | 'auto';
