/**
 * memoryManager — responds to OS memory-pressure and app-background signals by
 * trimming everything the app can rebuild: the image memory cache, the idle
 * Whisper model, and every registered in-memory LRU. It also kicks off the disk
 * sweeps at the right lifecycle moments.
 *
 * The wiring is injectable so the policy can be unit-tested without native
 * AppState.
 */
import { AppState, type AppStateStatus } from 'react-native';

import { clearImageMemoryCache } from '@/src/lib/memory/imageCache';
import { whisperIdleUnloader } from '@/src/lib/memory/whisperLifecycle';
import { runBackgroundSweep, runPressureSweep, type SweepResult } from '@/src/lib/storage/cleanup';

/** Anything that can shed memory on demand. Registered LRUs implement this. */
export interface ManagedCache {
  trimByFactor(keepFraction: number): number;
  clear(): void;
}

const managed = new Set<ManagedCache>();

export function registerManagedCache(cache: ManagedCache): void {
  managed.add(cache);
}

export function unregisterManagedCache(cache: ManagedCache): void {
  managed.delete(cache);
}

export function trimManagedCaches(keepFraction: number): void {
  for (const cache of managed) {
    try {
      cache.trimByFactor(keepFraction);
    } catch {
      // one bad cache must not stop the rest from trimming
    }
  }
}

export function clearManagedCaches(): void {
  for (const cache of managed) {
    try {
      cache.clear();
    } catch {
      /* ignore */
    }
  }
}

export interface EventSubscriptionLike {
  remove: () => void;
}

export interface AppStateLike {
  addEventListener(
    type: 'change' | 'memoryWarning' | 'blur' | 'focus',
    listener: (state: AppStateStatus) => void,
  ): EventSubscriptionLike;
}

export interface MemoryManagementDeps {
  appState?: AppStateLike;
  onPressure?: () => void | Promise<void>;
  onBackground?: () => void | Promise<void>;
}

/** Default pressure response: shed image RAM, unload idle Whisper, trim LRUs, aggressive disk sweep. */
export async function handleMemoryPressure(): Promise<SweepResult | null> {
  await clearImageMemoryCache();
  await whisperIdleUnloader.releaseIfIdle();
  trimManagedCaches(0.5);
  try {
    return await runPressureSweep();
  } catch {
    return null;
  }
}

/** Default background response: fuller disk sweep + a gentle LRU trim. */
export async function handleAppBackgrounded(): Promise<SweepResult | null> {
  trimManagedCaches(0.75);
  try {
    return await runBackgroundSweep();
  } catch {
    return null;
  }
}

/**
 * Subscribe to memory-pressure and background events. Returns an unsubscribe fn.
 * `memoryWarning` is primarily iOS; `change → background` covers both platforms.
 */
export function installMemoryManagement(deps: MemoryManagementDeps = {}): () => void {
  const appState: AppStateLike = deps.appState ?? (AppState as unknown as AppStateLike);
  const onPressure = deps.onPressure ?? handleMemoryPressure;
  const onBackground = deps.onBackground ?? handleAppBackgrounded;

  const pressureSub = appState.addEventListener('memoryWarning', () => {
    void onPressure();
  });

  const changeSub = appState.addEventListener('change', (state) => {
    if (state === 'background') {
      void onBackground();
    }
  });

  return () => {
    pressureSub.remove();
    changeSub.remove();
  };
}
