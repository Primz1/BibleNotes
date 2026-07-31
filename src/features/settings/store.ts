import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import type { WhisperModelId } from '@/src/features/transcription/whisperModels';
import type { ThemePreference } from '@/src/types/models';

export type EnrichmentMode = 'off' | 'on-device' | 'cloud';

/** Prefer file-system over AsyncStorage — no native rebuild required. */
const THEME_FILE = new File(Paths.document, 'settings-theme.json');

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'auto';
}

type SettingsState = {
  themePreference: ThemePreference;
  /** False until hydrate finishes (or fails). */
  themeHydrated: boolean;
  setThemePreference: (value: ThemePreference) => void;
  hydrateTheme: () => Promise<void>;
  enrichmentMode: EnrichmentMode;
  setEnrichmentMode: (value: EnrichmentMode) => void;
  whisperModel: WhisperModelId;
  setWhisperModel: (value: WhisperModelId) => void;
};

async function readStoredTheme(): Promise<ThemePreference | null> {
  try {
    if (!THEME_FILE.exists) return null;
    const raw = await THEME_FILE.text();
    const parsed = JSON.parse(raw) as { themePreference?: unknown };
    return isThemePreference(parsed.themePreference) ? parsed.themePreference : null;
  } catch {
    return null;
  }
}

async function writeStoredTheme(themePreference: ThemePreference): Promise<void> {
  try {
    if (!THEME_FILE.exists) {
      THEME_FILE.create({ intermediates: true, overwrite: true });
    }
    THEME_FILE.write(JSON.stringify({ themePreference }));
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

  enrichmentMode: 'off',
  setEnrichmentMode: (enrichmentMode) => set({ enrichmentMode }),
  whisperModel: 'base.en',
  setWhisperModel: (whisperModel) => set({ whisperModel }),
}));
