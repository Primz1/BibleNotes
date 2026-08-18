/**
 * Bounded LRU cache — the one approved shape for any in-memory cache that grows
 * with use. Uncapped memoization is a slow leak; every long-lived map in the app
 * must go through this so it can be trimmed on memory pressure.
 *
 * Ordering is maintained with a plain Map (insertion order === recency): reading
 * or writing a key moves it to the most-recently-used end, and eviction always
 * drops from the least-recently-used front.
 */
export type LruEvictReason = 'capacity' | 'size' | 'manual';

export interface LruOptions<K, V> {
  /** Hard ceiling on entry count. Must be >= 1. */
  maxEntries: number;
  /**
   * Optional hard ceiling on total accumulated size (e.g. bytes / rough item
   * cost). Requires `sizeOf`. Entries are evicted oldest-first until under cap.
   */
  maxSize?: number;
  /** Cost of a single value, used only when `maxSize` is set. Defaults to 1. */
  sizeOf?: (value: V, key: K) => number;
  /** Called for every evicted/removed entry (capacity, size, manual, clear). */
  onEvict?: (value: V, key: K, reason: LruEvictReason) => void;
}

export class LruCache<K, V> {
  private readonly map = new Map<K, V>();
  private readonly sizes = new Map<K, number>();
  private readonly maxEntries: number;
  private readonly maxSize: number;
  private readonly sizeOf: (value: V, key: K) => number;
  private readonly onEvict?: (value: V, key: K, reason: LruEvictReason) => void;
  private totalSize = 0;

  constructor(options: LruOptions<K, V>) {
    this.maxEntries = Math.max(1, Math.floor(options.maxEntries));
    this.maxSize = options.maxSize ?? Infinity;
    this.sizeOf = options.sizeOf ?? (() => 1);
    this.onEvict = options.onEvict;
  }

  get count(): number {
    return this.map.size;
  }

  get size(): number {
    return this.totalSize;
  }

  has(key: K): boolean {
    return this.map.has(key);
  }

  get(key: K): V | undefined {
    if (!this.map.has(key)) return undefined;
    const value = this.map.get(key) as V;
    // Touch: move to most-recently-used end.
    this.map.delete(key);
    this.map.set(key, value);
    return value;
  }

  /** Read without affecting recency (for diagnostics / breakdowns). */
  peek(key: K): V | undefined {
    return this.map.get(key);
  }

  set(key: K, value: V): void {
    if (this.map.has(key)) {
      this.removeInternal(key, 'manual', /* silent */ true);
    }
    const cost = Math.max(0, this.sizeOf(value, key));
    this.map.set(key, value);
    this.sizes.set(key, cost);
    this.totalSize += cost;
    this.evictIfNeeded();
  }

  delete(key: K): boolean {
    return this.removeInternal(key, 'manual', false);
  }

  clear(): void {
    for (const [key, value] of [...this.map.entries()]) {
      this.onEvict?.(value, key, 'manual');
    }
    this.map.clear();
    this.sizes.clear();
    this.totalSize = 0;
  }

  keys(): K[] {
    return [...this.map.keys()];
  }

  /** Drop least-recently-used entries until at most `targetCount` remain. */
  trimTo(targetCount: number): number {
    let removed = 0;
    const target = Math.max(0, Math.floor(targetCount));
    while (this.map.size > target) {
      const oldest = this.map.keys().next().value as K | undefined;
      if (oldest === undefined) break;
      this.removeInternal(oldest, 'capacity', false);
      removed++;
    }
    return removed;
  }

  /** Trim to a fraction of the current entry count (used on memory pressure). */
  trimByFactor(keepFraction: number): number {
    const fraction = Math.min(1, Math.max(0, keepFraction));
    return this.trimTo(Math.floor(this.map.size * fraction));
  }

  private evictIfNeeded(): void {
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value as K | undefined;
      if (oldest === undefined) break;
      this.removeInternal(oldest, 'capacity', false);
    }
    while (this.totalSize > this.maxSize && this.map.size > 0) {
      const oldest = this.map.keys().next().value as K | undefined;
      if (oldest === undefined) break;
      this.removeInternal(oldest, 'size', false);
    }
  }

  private removeInternal(key: K, reason: LruEvictReason, silent: boolean): boolean {
    if (!this.map.has(key)) return false;
    const value = this.map.get(key) as V;
    const cost = this.sizes.get(key) ?? 0;
    this.map.delete(key);
    this.sizes.delete(key);
    this.totalSize -= cost;
    if (!silent) this.onEvict?.(value, key, reason);
    return true;
  }
}
