import { getStudyDb } from '@/src/database/study/schema';
import { getTopicRefs, type TopicResult } from '@/src/database/study/queries';

/**
 * Read-through cache in front of `getTopicRefs`.
 *
 * A topic read is now a single attached join — fast — but it still crosses the
 * bridge and rebuilds a few thousand row objects, which is enough to show as a
 * blank frame on tap. Caching removes that entirely for anything the user is
 * likely to open next: the curated shortcuts, warmed once at startup, and
 * whatever is currently on screen or being typed toward.
 *
 * Entries are immutable — study.db is read-only and shipped with the app — so
 * a cached result can never go stale and there is no invalidation to get
 * wrong. The only bound is memory, handled by an LRU cap.
 */

/**
 * Shortcuts shown above the alphabet. Nave's own topic names, spelled exactly
 * as stored — "JESUS, THE CHRIST", not "Jesus" — because the lookup matches on
 * name. Ordered by how often someone is likely to want them, not by size.
 */
export const FEATURED_TOPICS = [
  'JESUS, THE CHRIST',
  'SALVATION',
  'GRACE OF GOD',
  'FAITH',
  'LOVE',
  'PRAYER',
  'MERCY',
  'HOLY SPIRIT',
  'FORGIVENESS',
  'REPENTANCE',
  'HOPE',
  'PEACE',
  'WISDOM',
  'JOY',
  'RIGHTEOUSNESS',
  'OBEDIENCE',
  'HUMILITY',
  'THANKFULNESS',
  'WORSHIP',
  'TEMPTATION',
] as const;

/**
 * Cap on *unpinned* entries. Featured topics are pinned and sit outside it, so
 * scrolling the A-Z list can never evict the shortcuts that were warmed at
 * startup — the eviction bug that cap would otherwise cause is the reason the
 * two sets are tracked separately.
 */
const MAX_ENTRIES = 24;

const pinned = new Set<string>(FEATURED_TOPICS);

/**
 * Insertion-ordered, which is what makes this an LRU: re-reading a key deletes
 * and reinserts it, moving it to the end, so the oldest key is always first.
 */
const cache = new Map<string, TopicResult | null>();

/** In-flight loads, so two taps on one topic issue a single query. */
const inFlight = new Map<string, Promise<TopicResult | null>>();

function remember(name: string, value: TopicResult | null) {
  cache.delete(name);
  cache.set(name, value);

  let unpinned = 0;
  for (const key of cache.keys()) if (!pinned.has(key)) unpinned++;

  for (const key of [...cache.keys()]) {
    if (unpinned <= MAX_ENTRIES) break;
    if (pinned.has(key)) continue;
    cache.delete(key);
    unpinned--;
  }
}

/** Cached result, or undefined when this topic has never been loaded. */
export function peekTopic(name: string): TopicResult | null | undefined {
  if (!cache.has(name)) return undefined;
  const value = cache.get(name) ?? null;
  remember(name, value); // touch
  return value;
}

/** Load a topic, sharing an in-flight request and caching the result. */
export function loadTopic(name: string): Promise<TopicResult | null> {
  const existing = inFlight.get(name);
  if (existing) return existing;

  const promise = (async () => {
    const db = await getStudyDb();
    const result = await getTopicRefs(db, name);
    remember(name, result);
    return result;
  })().finally(() => {
    inFlight.delete(name);
  });

  inFlight.set(name, promise);
  return promise;
}

/**
 * Load into cache without caring about the outcome.
 *
 * Speculative by nature — the user may never open this topic — so a failure
 * here is not an error anyone should hear about. It stays silent and the real
 * open path will surface the problem if it happens again.
 */
export function prefetchTopic(name: string): void {
  if (cache.has(name) || inFlight.has(name)) return;
  void loadTopic(name).catch(() => {});
}

/**
 * Warm the shortcut list.
 *
 * Sequential, not `Promise.all`: these run while the user is reading the
 * screen, and firing twenty queries at once would contend with whatever they
 * actually asked for. One at a time keeps the work invisible.
 */
export async function warmFeaturedTopics(): Promise<void> {
  for (const name of FEATURED_TOPICS) {
    if (cache.has(name)) continue;
    try {
      await loadTopic(name);
    } catch {
      // Warming is best-effort; a failure just means no head start.
    }
  }
}
