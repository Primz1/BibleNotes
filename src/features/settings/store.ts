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

/**
 * Live Scripture Detection is a beta feature with an explicit exit ramp, so it
 * gets its own file rather than a field in an existing one: removing the
 * feature means deleting this file's helpers and nothing else, and an older
 * build reading the other settings files is unaffected either way.
 */
function liveDetectionFile(): File {
  return new File(Paths.document, 'settings-live-detection.json');
}

function isWhisperModelId(value: unknown): value is WhisperModelId {
  return value === 'tiny.en' || value === 'base.en' || value === 'small.en';
}

type StoredLiveDetection = {
  liveVerseDetection?: unknown;
  liveWhisperModel?: unknown;
};

async function writeStoredLiveDetection(patch: {
  liveVerseDetection?: boolean;
  liveWhisperModel?: WhisperModelId;
}): Promise<void> {
  try {
    const file = liveDetectionFile();
    let current: StoredLiveDetection = {};
    if (file.exists) {
      try {
        current = JSON.parse(await file.text()) as StoredLiveDetection;
      } catch {
        current = {};
      }
    } else {
      file.create({ intermediates: true, overwrite: true });
    }
    const next = {
      liveVerseDetection:
        patch.liveVerseDetection ??
        (typeof current.liveVerseDetection === 'boolean'
          ? current.liveVerseDetection
          : false),
      liveWhisperModel:
        patch.liveWhisperModel ??
        (isWhisperModelId(current.liveWhisperModel)
          ? current.liveWhisperModel
          : 'base.en'),
    };
    file.write(JSON.stringify(next));
  } catch {
    // A lost preference is not worth surfacing.
  }
}

/** Load the saved beta flag and live model once at launch. Defaults: off / base.en. */
export async function hydrateLiveDetection(): Promise<void> {
  try {
    const file = liveDetectionFile();
    if (!file.exists) return;
    const parsed = JSON.parse(await file.text()) as StoredLiveDetection;
    const next: Partial<{ liveVerseDetection: boolean; liveWhisperModel: WhisperModelId }> = {};
    if (typeof parsed.liveVerseDetection === 'boolean') {
      next.liveVerseDetection = parsed.liveVerseDetection;
    }
    if (isWhisperModelId(parsed.liveWhisperModel)) {
      next.liveWhisperModel = parsed.liveWhisperModel;
    }
    if (Object.keys(next).length) useSettingsStore.setState(next);
  } catch {
    // Fall back to defaults.
  }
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
  /** "Live Scripture Detection (Beta)" — spec §8. Default off. */
  liveVerseDetection: boolean;
  setLiveVerseDetection: (value: boolean) => void;
  /**
   * Model used only while live detection is running. Separate from the batch
   * `whisperModel` — live mode has a harder latency budget, and Phase 0 has to
   * clear each size independently (spec §2). Default `base.en` for the
   * accuracy pass; Tiny remains available as a latency control.
   */
  liveWhisperModel: WhisperModelId;
  setLiveWhisperModel: (value: WhisperModelId) => void;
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

  liveVerseDetection: false,
  setLiveVerseDetection: (liveVerseDetection) => {
    set({ liveVerseDetection });
    void writeStoredLiveDetection({ liveVerseDetection });
  },

  liveWhisperModel: 'base.en',
  setLiveWhisperModel: (liveWhisperModel) => {
    set({ liveWhisperModel });
    void writeStoredLiveDetection({ liveWhisperModel });
  },
}));
