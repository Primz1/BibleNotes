import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';

export type NoteBottomPaneMode = 'none' | 'audio' | 'bible';

/** Fraction of the split area given to the note editor (rest is the bottom pane). */
export const EDITOR_RATIO_MIN = 0.32;
export const EDITOR_RATIO_MAX = 0.82;
export const EDITOR_RATIO_DEFAULT = 0.55;

const UI_FILE = new File(Paths.document, 'settings-note-ui.json');

function isPaneMode(value: unknown): value is NoteBottomPaneMode {
  return value === 'none' || value === 'audio' || value === 'bible';
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_RATIO_DEFAULT;
  return Math.min(EDITOR_RATIO_MAX, Math.max(EDITOR_RATIO_MIN, value));
}

type NoteUiState = {
  hydrated: boolean;
  bottomPaneMode: NoteBottomPaneMode;
  editorSplitRatio: number;
  setBottomPaneMode: (mode: NoteBottomPaneMode) => void;
  setEditorSplitRatio: (ratio: number) => void;
};

type StoredNoteUi = {
  bottomPaneMode?: unknown;
  editorSplitRatio?: unknown;
};

async function readStored(): Promise<StoredNoteUi | null> {
  try {
    if (!UI_FILE.exists) return null;
    const raw = await UI_FILE.text();
    return JSON.parse(raw) as StoredNoteUi;
  } catch {
    return null;
  }
}

async function writeStored(state: {
  bottomPaneMode: NoteBottomPaneMode;
  editorSplitRatio: number;
}): Promise<void> {
  try {
    if (!UI_FILE.exists) {
      UI_FILE.create({ intermediates: true, overwrite: true });
    }
    UI_FILE.write(JSON.stringify(state));
  } catch {
    // Persistence failure shouldn't block the UI.
  }
}

/**
 * Load note-editor split preferences once (app launch or first note open).
 * Prefer the module export over a store selector so Fast Refresh cannot leave
 * callers with a missing action on a stale singleton.
 */
export async function hydrateNoteUi(): Promise<void> {
  try {
    const stored = await readStored();
    if (stored) {
      useNoteUiStore.setState({
        hydrated: true,
        bottomPaneMode: isPaneMode(stored.bottomPaneMode) ? stored.bottomPaneMode : 'none',
        editorSplitRatio:
          typeof stored.editorSplitRatio === 'number'
            ? clampRatio(stored.editorSplitRatio)
            : EDITOR_RATIO_DEFAULT,
      });
      return;
    }
  } catch {
    // fall through
  }
  useNoteUiStore.setState({ hydrated: true });
}

let persistTimer: ReturnType<typeof setTimeout> | null = null;

function schedulePersist() {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    const { bottomPaneMode, editorSplitRatio } = useNoteUiStore.getState();
    void writeStored({ bottomPaneMode, editorSplitRatio });
  }, 280);
}

export const useNoteUiStore = create<NoteUiState>((set) => ({
  hydrated: false,
  bottomPaneMode: 'none',
  editorSplitRatio: EDITOR_RATIO_DEFAULT,

  setBottomPaneMode: (bottomPaneMode) => {
    set({ bottomPaneMode });
    schedulePersist();
  },

  setEditorSplitRatio: (ratio) => {
    set({ editorSplitRatio: clampRatio(ratio) });
    schedulePersist();
  },
}));
