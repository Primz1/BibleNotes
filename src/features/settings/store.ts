import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import type { WhisperModelId } from '@/src/features/transcription/whisperModels';
import type { ThemePreference } from '@/src/types/models';

/** Prefer file-system over AsyncStorage — no native rebuild required.
 * Lazy: constructing File(Paths.document, …) at module load crashes web SSR. */
function themeFile(): File {
  return new File(Paths.document, 'settings-theme.json');
}

/**
 * Persisted alongside the theme rather than in it, so an older build reading
 * the theme file still finds what it expects.
 *
 * The transcription model needs to survive a restart: without this it reset to
 * `base.en` every launch, so choosing Small looked like the setting simply
 * refused to change.
 */
function whisperFile(): File {
  return new File(Paths.document, 'settings-whisper.json');
}

function isWhisperModelId(value: unknown): value is WhisperModelId {
  return value === 'tiny.en' || value === 'base.en' || value === 'small.en';
}

async function writeStoredWhisperModel(whisperModel: WhisperModelId): Promise<void> {
  try {
    const file = whisperFile();
    if (!file.exists) file.create({ intermediates: true, overwrite: true });
    file.write(JSON.stringify({ whisperModel }));
  } catch {
    // A lost preference is not worth surfacing.
  }
}

/** Load the saved transcription model once at launch. */
export async function hydrateWhisperModel(): Promise<void> {
  try {
    const file = whisperFile();
    if (!file.exists) return;
    const parsed = JSON.parse(await file.text()) as { whisperModel?: unknown };
    if (isWhisperModelId(parsed.whisperModel)) {
      useSettingsStore.setState({ whisperModel: parsed.whisperModel });
    }
  } catch {
    // Fall back to the default.
  }
}

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'auto';
}

type SettingsState = {
  themePreference: ThemePreference;
  /** False until hydrate finishes (or fails). */
  themeHydrated: boolean;
  setThemePreference: (value: ThemePreference) => void;
  hydrateTheme: () => Promise<void>;
  whisperModel: WhisperModelId;
  setWhisperModel: (value: WhisperModelId) => void;
};

async function readStoredTheme(): Promise<ThemePreference | null> {
  try {
    const file = themeFile();
    if (!file.exists) return null;
    const raw = await file.text();
    const parsed = JSON.parse(raw) as { themePreference?: unknown };
    return isThemePreference(parsed.themePreference) ? parsed.themePreference : null;
  } catch {
    return null;
  }
}

async function writeStoredTheme(themePreference: ThemePreference): Promise<void> {
  try {
    const file = themeFile();
    if (!file.exists) {
      file.create({ intermediates: true, overwrite: true });
    }
    file.write(JSON.stringify({ themePreference }));
  } catch {
    // Persistence failure shouldn't block the toggle.
  }
}

/**
 * Load persisted theme preference once at launch.
 * Prefer importing this over selecting `s.hydrateTheme` so Fast Refresh cannot
 * leave the root layout calling an action missing from a stale store singleton.
 */
export async function hydrateTheme(): Promise<void> {
  try {
    const stored = await readStoredTheme();
    if (stored) {
      useSettingsStore.setState({ themePreference: stored, themeHydrated: true });
      return;
    }
  } catch {
    // fall through
  }
  useSettingsStore.setState({ themeHydrated: true });
}

export const useSettingsStore = create<SettingsState>((set) => ({
  themePreference: 'auto',
  themeHydrated: false,

  setThemePreference: (themePreference) => {
    set({ themePreference });
    void writeStoredTheme(themePreference);
  },

  hydrateTheme: () => hydrateTheme(),

  whisperModel: 'base.en',
  setWhisperModel: (whisperModel) => {
    set({ whisperModel });
    void writeStoredWhisperModel(whisperModel);
  },
}));
