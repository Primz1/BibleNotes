/**
 * Mounts once inside the app tree (after the splash is hidden and both DBs are
 * ready). It:
 *   1. Runs a cheap cache sweep AFTER first paint — via InteractionManager so it
 *      never delays startup or blocks the first frame.
 *   1b. Warms the Strong's browse index for the Words screen, for the same
 *      reason and in the same slot.
 *   2. Installs OS memory-pressure / app-background handlers for the session.
 *
 * Renders nothing.
 */
import { useEffect } from 'react';
import { InteractionManager } from 'react-native';

import { installMemoryManagement } from '@/src/lib/memory/memoryManager';
import { runLaunchSweep } from '@/src/lib/storage/cleanup';
import { warmLexicon } from '@/src/features/study/lexiconCache';

export function BackgroundHousekeeping(): null {
  useEffect(() => {
    let cancelled = false;

    const task = InteractionManager.runAfterInteractions(() => {
      if (cancelled) return;
      // Build the Words browse index now so the screen never has to show a
      // loading line. Same slot as the sweep: after first paint, off the
      // startup path.
      warmLexicon();
      runLaunchSweep()
        .then((result) => {
          if (__DEV__ && result.deletedCount > 0) {
            console.log(
              `[housekeeping] launch sweep freed ${result.freedBytes} bytes ` +
                `across ${result.deletedCount} file(s)`,
            );
          }
        })
        .catch((e) => {
          if (__DEV__) console.warn('[housekeeping] launch sweep failed', e);
        });
    });

    const uninstallMemory = installMemoryManagement();

    return () => {
      cancelled = true;
      task.cancel?.();
      uninstallMemory();
    };
  }, []);

  return null;
}
