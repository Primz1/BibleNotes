/**
 * Image cache control.
 *
 * STATUS: inactive. This app does not render images and does not depend on
 * `expo-image` (verified: it is not in package.json / node_modules, and no
 * component imports it). There is therefore no image memory or disk cache to cap
 * or clear today.
 *
 * These functions are intentionally no-ops rather than static imports of
 * `expo-image`: importing a module that isn't installed would break the Metro
 * bundle. When image attachments are added (schema already allows
 * `attachments.kind = 'image'`), wire the bodies to the verified expo-image API:
 *   - `Image.clearMemoryCache()` / `Image.clearDiskCache()`
 *   - `Image.configureCache({ maxMemoryCost, maxMemoryCount })` (iOS) to cap RAM
 * and set `cachePolicy="disk"` + `recyclingKey` on list images.
 */

/** Drop the in-memory image cache (RAM). No-op until expo-image is adopted. */
export async function clearImageMemoryCache(): Promise<boolean> {
  return false;
}

/** Drop the on-disk image cache. No-op until expo-image is adopted. */
export async function clearImageDiskCache(): Promise<boolean> {
  return false;
}

/** Apply a RAM ceiling to the image memory cache (iOS). No-op until adopted. */
export function configureImageMemoryCap(): void {
  // Intentionally empty — see file header.
}

/** Whether image cache management is wired to a real image library. */
export const IMAGE_CACHE_ACTIVE = false;
