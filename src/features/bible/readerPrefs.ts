import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import { useBibleStore } from '@/src/features/bible/store';
import {
  DEFAULT_TRANSLATION,
  isKnownTranslation,
} from '@/src/features/bible/translations';
import { getBookById } from '@/src/utils/bookNames';

/**
 * Small, persisted reader memory: where you were and how you like to read.
 *
 * Deliberately separate from `useBibleStore`, which holds live position and
 * re-renders the reader on every chapter turn. This slice is written on a
 * debounce and read once at launch, so remembering things costs nothing at
 * scroll time.
 *
 * Follows the same file-backed approach as the settings store — no
 * AsyncStorage, so nothing here needs a native rebuild.
 */

/** Writes coalesce to this window; chapter turns come in bursts. */
export const PERSIST_DEBOUNCE_MS = 300;

/** Lazy: building a File at module load crashes web SSR. */
function prefsFile(): File {
  return new File(Paths.document, 'reader-prefs.json');
}

export type ReaderPrefsSnapshot = {
  lastBookId: number;
  lastChapter: number;
  lastVerse: number | null;
  lastTranslation: string;
  redLetterEnabled: boolean;
};

type ReaderPrefsState = ReaderPrefsSnapshot & {
  /** False until hydration finishes or fails. */
  hydrated: boolean;
  /**
   * Translation in use before entering interlinear, so leaving it can put the
   * reader back. Session-only — a stale value from a previous launch would
   * silently override a deliberate translation choice.
   */
  previousTranslationId: string | null;

  rememberPosition: (bookId: number, chapter: number, verse?: number | null) => void;
  rememberTranslation: (translation: string) => void;
  setRedLetterEnabled: (enabled: boolean) => void;
  setPreviousTranslationId: (id: string | null) => void;
};

const DEFAULTS: ReaderPrefsSnapshot = {
  lastBookId: 43,
  lastChapter: 3,
  lastVerse: null,
  lastTranslation: 'WEB',
  redLetterEnabled: true,
};

function isSnapshot(value: unknown): value is Partial<ReaderPrefsSnapshot> {
  return typeof value === 'object' && value !== null;
}

/** Narrow each field individually — a partially corrupt file still loads. */
function coerce(parsed: Partial<ReaderPrefsSnapshot>): Partial<ReaderPrefsSnapshot> {
  const out: Partial<ReaderPrefsSnapshot> = {};
  if (typeof parsed.lastBookId === 'number' && parsed.lastBookId >= 1 && parsed.lastBookId <= 66) {
    out.lastBookId = Math.floor(parsed.lastBookId);
  }
  if (typeof parsed.lastChapter === 'number' && parsed.lastChapter >= 1) {
    out.lastChapter = Math.floor(parsed.lastChapter);
  }
  if (parsed.lastVerse === null) {
    out.lastVerse = null;
  } else if (typeof parsed.lastVerse === 'number' && parsed.lastVerse >= 1) {
    out.lastVerse = Math.floor(parsed.lastVerse);
  }
  if (typeof parsed.lastTranslation === 'string' && parsed.lastTranslation) {
    out.lastTranslation = parsed.lastTranslation;
  }
  if (typeof parsed.redLetterEnabled === 'boolean') {
    out.redLetterEnabled = parsed.redLetterEnabled;
  }
  return out;
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    const s = useReaderPrefsStore.getState();
    const snapshot: ReaderPrefsSnapshot = {
      lastBookId: s.lastBookId,
      lastChapter: s.lastChapter,
      lastVerse: s.lastVerse,
      lastTranslation: s.lastTranslation,
      redLetterEnabled: s.redLetterEnabled,
    };
    try {
      const file = prefsFile();
      if (!file.exists) file.create({ intermediates: true, overwrite: true });
      file.write(JSON.stringify(snapshot));
    } catch {
      // Losing a remembered position is not worth surfacing.
    }
  }, PERSIST_DEBOUNCE_MS);
}

/**
 * Load remembered reader state once at launch and open the reader there.
 *
 * Seeding `useBibleStore` happens here rather than in the reader component
 * because the reader only mounts when its tab is first focused — by then a
 * "restore my place" effect would visibly jump the user from Genesis.
 */
export async function hydrateReaderPrefs(): Promise<void> {
  let loaded: Partial<ReaderPrefsSnapshot> = {};
  try {
    const file = prefsFile();
    if (file.exists) {
      const parsed: unknown = JSON.parse(await file.text());
      if (isSnapshot(parsed)) loaded = coerce(parsed);
    }
  } catch {
    // fall through to defaults
  }

  useReaderPrefsStore.setState({ ...loaded, hydrated: true });

  const { lastBookId, lastChapter, lastTranslation } = useReaderPrefsStore.getState();
  const book = getBookById(lastBookId);
  if (!book) return;
  // Chapter counts differ between books; a stale chapter would query nothing.
  const chapter = Math.min(Math.max(1, lastChapter), book.chapterCount);
  useBibleStore.setState({
    bookId: lastBookId,
    chapter,
    translation: isKnownTranslation(lastTranslation) ? lastTranslation : DEFAULT_TRANSLATION,
  });
}

export const useReaderPrefsStore = create<ReaderPrefsState>((set) => ({
  ...DEFAULTS,
  hydrated: false,
  previousTranslationId: null,

  rememberPosition: (lastBookId, lastChapter, lastVerse = null) => {
    set({ lastBookId, lastChapter, lastVerse });
    schedulePersist();
  },

  rememberTranslation: (lastTranslation) => {
    set({ lastTranslation });
    schedulePersist();
  },

  setRedLetterEnabled: (redLetterEnabled) => {
    set({ redLetterEnabled });
    schedulePersist();
  },

  // Session-only, so no persist.
  setPreviousTranslationId: (previousTranslationId) => set({ previousTranslationId }),
}));

/** Test seam: flush any queued write immediately. */
export function flushReaderPrefsForTest(): void {
  if (!persistTimer) return;
  clearTimeout(persistTimer);
  persistTimer = null;
}
