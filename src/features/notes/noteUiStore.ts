import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';

export type NoteBottomPaneMode = 'none' | 'audio' | 'bible' | 'study';

/** Fraction of the split area given to the note editor (rest is the bottom pane). */
export const EDITOR_RATIO_MIN = 0.28;
export const EDITOR_RATIO_MAX = 0.78;
export const EDITOR_RATIO_DEFAULT = 0.55;
/** Absolute min pane height (pt) — used with measured container height. */
export const PANE_MIN_HEIGHT = 120;

/** Lazy: File(Paths.document, …) at module load crashes web SSR. */
function uiFile(): File {
  return new File(Paths.document, 'settings-note-ui.json');
}

type RatioByMode = Partial<Record<Exclude<NoteBottomPaneMode, 'none'>, number>>;

function isPaneMode(value: unknown): value is NoteBottomPaneMode {
  return value === 'none' || value === 'audio' || value === 'bible' || value === 'study';
}

function clampRatio(value: number): number {
  if (!Number.isFinite(value)) return EDITOR_RATIO_DEFAULT;
  return Math.min(EDITOR_RATIO_MAX, Math.max(EDITOR_RATIO_MIN, value));
}

type NoteUiState = {
  hydrated: boolean;
  bottomPaneMode: NoteBottomPaneMode;
  /** Active editor ratio (mirrors the ratio for the current pane mode). */
  editorSplitRatio: number;
  /** Persisted ratio per pane mode so audio/bible/study remember their own split. */
  splitRatioByMode: RatioByMode;
  /** Last note the user opened — destination for study capture until explicitly cleared. */
  currentNoteId: string | null;
  setBottomPaneMode: (mode: NoteBottomPaneMode) => void;
  setEditorSplitRatio: (ratio: number) => void;
  setCurrentNoteId: (id: string | null) => void;
};

type StoredNoteUi = {
  bottomPaneMode?: unknown;
  editorSplitRatio?: unknown;
  splitRatioByMode?: unknown;
  currentNoteId?: unknown;
};

async function readStored(): Promise<StoredNoteUi | null> {
  try {
    const file = uiFile();
    if (!file.exists) return null;
    const raw = await file.text();
    return JSON.parse(raw) as StoredNoteUi;
  } catch {
    return null;
  }
}

async function writeStored(state: {
  bottomPaneMode: NoteBottomPaneMode;
  editorSplitRatio: number;
  splitRatioByMode: RatioByMode;
  currentNoteId: string | null;
}): Promise<void> {
  try {
    const file = uiFile();
    if (!file.exists) {
      file.create({ intermediates: true, overwrite: true });
    }
    file.write(JSON.stringify(state));
  } catch {
    // Persistence failure shouldn't block the UI.
  }
}

function parseRatioByMode(value: unknown, fallback: number): RatioByMode {
  if (!value || typeof value !== 'object') {
    return { audio: fallback, bible: fallback, study: fallback };
  }
  const raw = value as Record<string, unknown>;
  return {
    audio: typeof raw.audio === 'number' ? clampRatio(raw.audio) : fallback,
    bible: typeof raw.bible === 'number' ? clampRatio(raw.bible) : fallback,
    study: typeof raw.study === 'number' ? clampRatio(raw.study) : fallback,
  };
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
      const ratio =
        typeof stored.editorSplitRatio === 'number'
          ? clampRatio(stored.editorSplitRatio)
          : EDITOR_RATIO_DEFAULT;
      const mode = isPaneMode(stored.bottomPaneMode) ? stored.bottomPaneMode : 'none';
      const byMode = parseRatioByMode(stored.splitRatioByMode, ratio);
      const activeRatio =
        mode !== 'none' && byMode[mode] != null ? byMode[mode]! : ratio;
      useNoteUiStore.setState({
        hydrated: true,
        bottomPaneMode: mode,
        editorSplitRatio: activeRatio,
        splitRatioByMode: byMode,
        currentNoteId:
          typeof stored.currentNoteId === 'string' ? stored.currentNoteId : null,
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
    const { bottomPaneMode, editorSplitRatio, splitRatioByMode, currentNoteId } =
      useNoteUiStore.getState();
    void writeStored({
      bottomPaneMode,
      editorSplitRatio,
      splitRatioByMode,
      currentNoteId,
    });
  }, 280);
}

export const useNoteUiStore = create<NoteUiState>((set, get) => ({
  hydrated: false,
  bottomPaneMode: 'none',
  editorSplitRatio: EDITOR_RATIO_DEFAULT,
  splitRatioByMode: {
    audio: EDITOR_RATIO_DEFAULT,
    bible: EDITOR_RATIO_DEFAULT,
    study: EDITOR_RATIO_DEFAULT,
  },
  currentNoteId: null,

  setBottomPaneMode: (bottomPaneMode) => {
    const { splitRatioByMode } = get();
    const nextRatio =
      bottomPaneMode === 'none'
        ? get().editorSplitRatio
        : (splitRatioByMode[bottomPaneMode] ?? EDITOR_RATIO_DEFAULT);
    set({ bottomPaneMode, editorSplitRatio: nextRatio });
    schedulePersist();
  },

  setEditorSplitRatio: (ratio) => {
    const clamped = clampRatio(ratio);
    const mode = get().bottomPaneMode;
    set((state) => ({
      editorSplitRatio: clamped,
      splitRatioByMode:
        mode === 'none'
          ? state.splitRatioByMode
          : { ...state.splitRatioByMode, [mode]: clamped },
    }));
    schedulePersist();
  },

  setCurrentNoteId: (currentNoteId) => {
    set({ currentNoteId });
    schedulePersist();
  },
}));
