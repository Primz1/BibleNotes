import { LruCache } from '../lru';

describe('LruCache', () => {
  it('evicts the least-recently-used entry past the entry cap', () => {
    const cache = new LruCache<string, number>({ maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3); // evicts 'a'
    expect(cache.has('a')).toBe(false);
    expect(cache.has('b')).toBe(true);
    expect(cache.has('c')).toBe(true);
    expect(cache.count).toBe(2);
  });

  it('treats a read as a use (protects a re-read key from eviction)', () => {
    const cache = new LruCache<string, number>({ maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1); // 'a' becomes most-recent
    cache.set('c', 3); // evicts 'b', not 'a'
    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
  });

  it('enforces a total size cap with sizeOf, evicting oldest first', () => {
    const evicted: string[] = [];
    const cache = new LruCache<string, string>({
      maxEntries: 100,
      maxSize: 10,
      sizeOf: (v) => v.length,
      onEvict: (_v, k) => evicted.push(k),
    });
    cache.set('a', '12345'); // 5
    cache.set('b', '12345'); // 5 -> total 10 (ok)
    cache.set('c', '1'); // 1 -> total 11 -> evict oldest 'a'
    expect(cache.has('a')).toBe(false);
    expect(cache.size).toBeLessThanOrEqual(10);
    expect(evicted).toContain('a');
  });

  it('trimByFactor drops the oldest fraction on demand (memory pressure)', () => {
    const cache = new LruCache<number, number>({ maxEntries: 10 });
    for (let i = 0; i < 8; i++) cache.set(i, i);
    const removed = cache.trimByFactor(0.5); // keep floor(8*0.5)=4
    expect(cache.count).toBe(4);
    expect(removed).toBe(4);
    // Oldest (0..3) evicted; newest kept.
    expect(cache.has(0)).toBe(false);
    expect(cache.has(7)).toBe(true);
  });

  it('clear() empties the cache and resets size', () => {
    const cache = new LruCache<string, number>({ maxEntries: 5, sizeOf: () => 3, maxSize: 100 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();
    expect(cache.count).toBe(0);
    expect(cache.size).toBe(0);
  });
});
