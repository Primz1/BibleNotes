import { File, Paths } from 'expo-file-system';
import { create } from 'zustand';

import type { WhisperModelId } from '@/src/features/transcription/whisperModels';
import type { ThemePreference } from '@/src/types/models';

export type EnrichmentMode = 'off' | 'on-device' | 'cloud';

/** Prefer file-system over AsyncStorage — no native rebuild required.
 * Lazy: constructing File(Paths.document, …) at module load crashes web SSR. */
function themeFile(): File {
  return new File(Paths.document, 'settings-theme.json');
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
  enrichmentMode: EnrichmentMode;
  setEnrichmentMode: (value: EnrichmentMode) => void;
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

  enrichmentMode: 'off',
  setEnrichmentMode: (enrichmentMode) => set({ enrichmentMode }),
  whisperModel: 'base.en',
  setWhisperModel: (whisperModel) => set({ whisperModel }),
}));
