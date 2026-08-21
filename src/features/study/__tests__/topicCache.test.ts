import { FEATURED_TOPICS, loadTopic, peekTopic, prefetchTopic } from '../topicCache';

/**
 * The cache is the only thing standing between a tap and a visible delay, and
 * every way it can fail is silent: an evicted shortcut just feels slow again,
 * and a duplicated in-flight load just costs twice. Neither surfaces an error,
 * so they get asserted here instead.
 */

const mockGetTopicRefs = jest.fn();

jest.mock('@/src/database/study/schema', () => ({
  getStudyDb: jest.fn(async () => ({}) as never),
}));

jest.mock('@/src/database/study/queries', () => ({
  getTopicRefs: (...args: unknown[]) => mockGetTopicRefs(...args),
}));

const result = (name: string) => ({ id: 1, name, section: 'A', entries: [] });

beforeEach(() => {
  mockGetTopicRefs.mockReset();
  mockGetTopicRefs.mockImplementation(async (_db: unknown, name: string) => result(name));
});

test('a loaded topic is served from cache without querying again', async () => {
  await loadTopic('AARON');
  expect(mockGetTopicRefs).toHaveBeenCalledTimes(1);

  expect(peekTopic('AARON')).toEqual(result('AARON'));
  expect(mockGetTopicRefs).toHaveBeenCalledTimes(1);
});

test('concurrent loads of one topic share a single query', async () => {
  const [a, b] = await Promise.all([loadTopic('ABBA'), loadTopic('ABBA')]);

  expect(mockGetTopicRefs).toHaveBeenCalledTimes(1);
  expect(a).toEqual(b);
});

test('an unknown topic reports as never loaded, not as a miss', () => {
  expect(peekTopic('NOT-LOADED-YET')).toBeUndefined();
});

test('a topic that genuinely does not exist caches its null', async () => {
  mockGetTopicRefs.mockResolvedValueOnce(null);
  await loadTopic('NO-SUCH-TOPIC');

  // null, not undefined — the difference between "known absent" and "unknown",
  // which is what stops the UI re-querying a topic that will never resolve.
  expect(peekTopic('NO-SUCH-TOPIC')).toBeNull();
  expect(mockGetTopicRefs).toHaveBeenCalledTimes(1);
});

test('scrolling far past the cap never evicts a featured topic', async () => {
  for (const name of FEATURED_TOPICS) await loadTopic(name);

  // Far more browsing than the unpinned cap allows.
  for (let i = 0; i < 200; i++) await loadTopic(`FILLER-${i}`);

  for (const name of FEATURED_TOPICS) {
    expect(peekTopic(name)).toEqual(result(name));
  }
});

test('unpinned entries are bounded', async () => {
  for (let i = 0; i < 200; i++) await loadTopic(`TRANSIENT-${i}`);

  // The oldest transient must be gone; the newest must still be there.
  expect(peekTopic('TRANSIENT-0')).toBeUndefined();
  expect(peekTopic('TRANSIENT-199')).toEqual(result('TRANSIENT-199'));
});

test('prefetching an already-cached topic issues no query', async () => {
  await loadTopic('PREFETCHED');
  mockGetTopicRefs.mockClear();

  prefetchTopic('PREFETCHED');
  await Promise.resolve();

  expect(mockGetTopicRefs).not.toHaveBeenCalled();
});

test('a failed prefetch neither throws nor poisons the cache', async () => {
  mockGetTopicRefs.mockRejectedValueOnce(new Error('db gone'));

  prefetchTopic('FLAKY');
  await new Promise((r) => setTimeout(r, 0));

  // Nothing cached, so the real open path retries rather than inheriting the
  // failure — a speculative miss must not become a permanent one.
  expect(peekTopic('FLAKY')).toBeUndefined();

  await expect(loadTopic('FLAKY')).resolves.toEqual(result('FLAKY'));
});
