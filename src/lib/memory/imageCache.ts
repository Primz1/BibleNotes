/**
 * Image cache control.
 *
 * STATUS: inactive. This app does not render images and does not depend on
 * `expo-image` (verified: it is not in package.json / node_modules, and no
 * component imports it). There is therefore no image memory or disk cache to cap
 * or clear today.
 *
 * This is intentionally a no-op rather than a static import of `expo-image`:
 * importing a module that isn't installed would break the Metro bundle. When
 * image attachments are added (schema already allows `attachments.kind =
 * 'image'`), wire the body to the verified expo-image API — `clearMemoryCache`
 * / `clearDiskCache`, and `configureCache({ maxMemoryCost, maxMemoryCount })`
 * on iOS to cap RAM — and set `cachePolicy="disk"` + `recyclingKey` on list
 * images.
 *
 * The disk-clear and memory-cap counterparts were removed as unreferenced;
 * add them back alongside the real implementation rather than ahead of it.
 */

/** Drop the in-memory image cache (RAM). No-op until expo-image is adopted. */
export async function clearImageMemoryCache(): Promise<boolean> {
  return false;
}
