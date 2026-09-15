import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { FlashList, type FlashListRef, type ListRenderItemInfo } from '@shopify/flash-list';
import { Check, ChevronLeft, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import * as Sentry from '@sentry/react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { VerseListSkeleton } from '@/src/components/Skeleton';
import { getStudyDb } from '@/src/database/study/schema';
import { getBibleDb } from '@/src/database/bible';
import { searchVersesDetailed } from '@/src/database/bible/queries';
import {
  getPassageWindow,
  getTopicsByName,
  listTopics,
  searchTopics,
  type PassageWindow,
  type TopicResult,
  type TopicRoot,
  type TopicSummary,
} from '@/src/database/study/queries';
import { getAppDb } from '@/src/database';
import {
  addUserTopicRefs,
  createUserTopic,
  deleteUserTopic,
  listUserTopics,
  removeUserTopicRef,
  searchUserTopics,
  topicSlug,
  type UserTopic,
} from '@/src/database/app/userTopics';
import {
  loadUserTopic,
  userTopicToSummary,
} from '@/src/features/study/userTopicAdapter';
import { AlphabetRail } from '@/src/features/study/AlphabetRail';
import { useBibleStore } from '@/src/features/bible/store';
import { useReaderJumpStore } from '@/src/features/bible/readerJumpStore';
import { useBasketStore } from '@/src/features/study/basketStore';
import { emphasisStems, splitEmphasis } from '@/src/features/study/emphasis';
import {
  FEATURED_TOPICS,
  loadTopic,
  peekTopic,
  prefetchTopic,
  warmFeaturedTopics,
} from '@/src/features/study/topicCache';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { formatReference } from '@/src/utils/bookNames';
import { titleCaseName } from '@/src/utils/displayCase';
import { userFacingError } from '@/src/utils/userFacingError';

/** Rows count as visible once half of them are on screen. */
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

/**
 * How many verses a newly created topic is seeded with.
 *
 * A common word like "sit" appears in hundreds of verses; pulling every one in
 * would make the topic unreadable and slow to open. This is a starting point
 * to trim, not a concordance.
 */
const TOPIC_SEED_LIMIT = 60;

type Props = {
  /** Shared with the word-study box above, so one query drives both. */
  query: string;
};

type Row =
  | { kind: 'letter'; id: string; letter: string }
  | { kind: 'topic'; id: string; topic: TopicSummary; userTopic?: UserTopic }
  | { kind: 'createTopic'; id: string; name: string }
  | { kind: 'hint'; id: string; text: string }
  | { kind: 'topicAction'; id: string; label: string; action: 'addBasket' | 'refill' | 'delete' }
  | { kind: 'note'; id: string; summary: string }
  | { kind: 'roots'; id: string; roots: TopicRoot[] }
  | { kind: 'entryLabel'; id: string; label: string }
  | {
      kind: 'ref';
      id: string;
      bookId: number;
      chapter: number;
      verse: number | null;
      isWholeChapter: boolean;
      inherited: boolean;
      text: string | null;
      /** `user_topic_refs.id` when this row belongs to a curated topic. */
      refId?: string;
    };

/**
 * Nave's topical index, inside Study mode.
 *
 * Two states, one component: a browsable/searchable list of topics, and a
 * single topic opened to its references. Topics are Nave's own 1897 editorial
 * groupings — the UI says so rather than presenting them as derived fact.
 *
 * Verses render in the same lightweight row the word-study list uses, not
 * `RibbonVerse`: a topic like PRAYER has 711 references, and RibbonVerse
 * fetches per verse and carries four expandable tabs. Tapping a row toggles
 * the existing study basket, so topical passages reach a note through exactly
 * the same insert/undo path as word study.
 */
export function TopicBrowser({ query }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const setPassage = useBibleStore((s) => s.setPassage);
  const requestJump = useReaderJumpStore((s) => s.requestJump);
  const listRef = useRef<FlashListRef<Row>>(null);
  const [topics, setTopics] = useState<TopicSummary[]>([]);
  const [featured, setFeatured] = useState<TopicSummary[]>([]);
  const [openTopic, setOpenTopic] = useState<TopicResult | null>(null);
  /** Curated topics, merged into the same list as Nave's. */
  const [userTopics, setUserTopics] = useState<UserTopic[]>([]);
  /**
   * Set while a curated topic is open. `openTopic.id` is a sentinel for these,
   * so the real `app.db` id has to be tracked next to it.
   */
  const [openUserTopic, setOpenUserTopic] = useState<UserTopic | null>(null);
  /** Bumped to force a reload after a topic or ref changes. */
  const [topicsTick, setTopicsTick] = useState(0);
  const [rootsOpen, setRootsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [peekTarget, setPeekTarget] = useState<{
    id: string;
    bookId: number;
    chapter: number;
    verse: number;
  } | null>(null);
  const [peek, setPeek] = useState<PassageWindow | null>(null);
  /** Transient message for a curated topic action (e.g. refill found nothing). */
  const [notice, setNotice] = useState<string | null>(null);

  const toggleRef = useBasketStore((s) => s.toggleRef);
  const basketHas = useBasketStore((s) => s.hasRef);
  const basketCount = useBasketStore((s) => s.items.length);

  // Shortcuts and their reference data are loaded once, up front. The warm
  // runs after the list is on screen so it competes with nothing the user is
  // waiting for.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = await getStudyDb();
        const rows = await getTopicsByName(db, FEATURED_TOPICS);
        if (!cancelled) setFeatured(rows);
        await warmFeaturedTopics();
      } catch {
        // Shortcuts are an accelerator; the A-Z list below still works.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // List: either the browse set or search results, depending on the query.
  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      setLoading(true);
      setError(null);
      const trimmed = query.trim();

      // The two sources live in different databases and fail independently.
      // Sharing one try/catch meant a hiccup opening `app.db` blanked Nave's
      // 5,319 topics as well — and vice versa. Only report an error when the
      // index itself is unavailable; curated topics failing is not worth
      // taking the whole browser down for.
      const [naveResult, mineResult] = await Promise.allSettled([
        (async () => {
          const db = await getStudyDb();
          return trimmed ? searchTopics(db, query) : listTopics(db);
        })(),
        (async () => {
          const appDb = await getAppDb();
          return trimmed ? searchUserTopics(appDb, query) : listUserTopics(appDb);
        })(),
      ]);

      if (cancelled) return;

      if (naveResult.status === 'fulfilled') {
        setTopics(naveResult.value);
        setError(null);
      } else {
        if (__DEV__) console.error('[topics]', naveResult.reason);
        Sentry.captureException(naveResult.reason);
        setError(userFacingError(naveResult.reason, 'Couldn’t load topics.'));
      }

      if (mineResult.status === 'fulfilled') {
        setUserTopics(mineResult.value);
      } else {
        if (__DEV__) console.error('[user topics]', mineResult.reason);
        Sentry.captureException(mineResult.reason);
        setUserTopics([]);
      }

      setLoading(false);
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, topicsTick]);

  // Speculatively load what the current results are pointing at. Typing "jo"
  // narrows to JOY / JOSEPH long before the user commits, so by the time they
  // tap, the rows are usually already in memory. Capped at the few rows a
  // person can actually see and reach.
  useEffect(() => {
    if (openTopic) return;
    const handle = setTimeout(() => {
      for (const t of topics.slice(0, 5)) prefetchTopic(t.name);
    }, 200);
    return () => clearTimeout(handle);
  }, [topics, openTopic]);

  // Warm what is actually on screen, but only once scrolling settles. Firing
  // during a flick would queue hundreds of loads for rows already gone, so the
  // timer is reset on every viewability change and only the final resting set
  // is ever fetched.
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { item: Row }[] }) => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      const names = viewableItems
        .map((v) => (v.item?.kind === 'topic' ? v.item.topic.name : null))
        .filter((n): n is string => !!n)
        .slice(0, 8);
      if (!names.length) return;
      settleTimer.current = setTimeout(() => {
        for (const name of names) prefetchTopic(name);
      }, 350);
    },
    []
  );

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    []
  );

  // Typing again returns to the list rather than stranding you inside a topic.
  useEffect(() => {
    setOpenTopic(null);
    setPeekTarget(null);
    setPeek(null);
  }, [query]);

  // Back closes an open topic before it leaves the screen. Without this the
  // gesture skips straight out of Search, losing the list you were browsing.
  useEffect(() => {
    if (!openTopic) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (peekTarget) {
        setPeekTarget(null);
        setPeek(null);
        return true;
      }
      setOpenTopic(null);
      setOpenUserTopic(null);
      return true;
    });
    return () => sub.remove();
  }, [openTopic, peekTarget]);

  useEffect(() => {
    if (!peekTarget) {
      setPeek(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const db = await getStudyDb();
        const window = await getPassageWindow(
          db,
          peekTarget.bookId,
          peekTarget.chapter,
          peekTarget.verse
        );
        if (!cancelled) setPeek(window);
      } catch {
        if (!cancelled) setPeek(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [peekTarget]);

  const openReader = (bookId: number, chapter: number, verse?: number | null) => {
    setPassage(bookId, chapter);
    if (verse != null) {
      requestJump({ bookId, chapter, verse, select: true });
    }
    router.push('/(tabs)/bible');
  };

  const open = useCallback(async (name: string) => {
    setPeekTarget(null);
    setPeek(null);
    setOpenUserTopic(null);
    const cached = peekTopic(name);
    if (cached !== undefined) {
      setError(null);
      setOpenTopic(cached);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      setOpenTopic(await loadTopic(name));
    } catch (e) {
      if (__DEV__) console.error('[topic]', e);
      Sentry.captureException(e);
      setError(userFacingError(e, 'Couldn’t open that topic.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const translation = useBibleStore((s) => s.translation);

  /**
   * Fill a topic with every verse matching its name.
   *
   * Precise search only — an any-word broadening would seed the topic with
   * verses that merely share a word, the noise the search fix removed.
   *
   * @returns how many references the topic holds afterwards.
   */
  const seedFromScripture = useCallback(
    async (topic: UserTopic): Promise<number> => {
      const appDb = await getAppDb();
      const bible = await getBibleDb();
      const found = await searchVersesDetailed(
        bible,
        topic.name,
        translation,
        TOPIC_SEED_LIMIT
      );
      if (!found.rows.length) return 0;
      await addUserTopicRefs(
        appDb,
        topic.id,
        found.rows.map((v) => ({
          bookId: v.book_id,
          chapter: v.chapter,
          verseStart: v.verse,
        }))
      );
      return found.rows.length;
    },
    [translation]
  );

  /**
   * Open a curated topic through the same view Nave's topics use.
   *
   * An empty topic fills itself on the way in. Seeding used to happen only at
   * creation, so any topic made before that — or one whose search came back
   * empty at the time — stayed permanently blank with no way to populate it.
   */
  const openUser = useCallback(
    async (topic: UserTopic) => {
      setPeekTarget(null);
      setPeek(null);
      setLoading(true);
      setError(null);
      try {
        let loaded = await loadUserTopic(topic, translation);
        if (!loaded.refs.length) {
          try {
            if (await seedFromScripture(topic)) {
              loaded = await loadUserTopic(topic, translation);
              setTopicsTick((t) => t + 1);
            }
          } catch (e) {
            // An unfilled topic is still openable; don't lose it over this.
            if (__DEV__) console.warn('[topic seed]', e);
            Sentry.captureException(e);
          }
        }
        setOpenUserTopic(topic);
        setOpenTopic(loaded.result);
      } catch (e) {
        if (__DEV__) console.error('[user topic]', e);
        Sentry.captureException(e);
        setError(userFacingError(e, 'Couldn’t open that topic.'));
      } finally {
        setLoading(false);
      }
    },
    [seedFromScripture, translation]
  );

  const refreshOpenUserTopic = useCallback(async () => {
    if (!openUserTopic) return;
    const { result } = await loadUserTopic(openUserTopic, translation);
    setOpenTopic(result);
    setTopicsTick((t) => t + 1);
  }, [openUserTopic, translation]);

  /**
   * Create the topic the user searched for, filled in from Scripture.
   *
   * The point of adding "Sit" is that Nave's has no entry for it — so the
   * topic arrives already carrying every verse containing the word, rather
   * than empty and waiting to be assembled a basket at a time. Trim what you
   * don't want; that's far less work than gathering it.
   */
  const createAndOpen = useCallback(
    async (name: string) => {
      setLoading(true);
      setError(null);
      try {
        const appDb = await getAppDb();
        const topic = await createUserTopic(appDb, name);
        setTopicsTick((t) => t + 1);
        // `openUser` seeds an empty topic on the way in, so creation needs no
        // seeding path of its own.
        await openUser(topic);
      } catch (e) {
        Sentry.captureException(e);
        setError(userFacingError(e, 'Couldn’t create that topic.'));
        setLoading(false);
      }
    },
    [openUser, translation]
  );

  /**
   * Move whatever is in the study basket into this topic.
   *
   * The basket is already how selected verses travel to a note, so it is also
   * the way they reach a topic — no second collection mechanism.
   */
  const addBasketToTopic = useCallback(async () => {
    if (!openUserTopic) return;
    const items = useBasketStore.getState().items;
    if (!items.length) return;
    try {
      const appDb = await getAppDb();
      await addUserTopicRefs(
        appDb,
        openUserTopic.id,
        items.map((i) => ({
          bookId: i.ref.bookId,
          chapter: i.ref.chapter,
          verseStart: i.ref.verse,
        }))
      );
      useBasketStore.getState().clear();
      await refreshOpenUserTopic();
    } catch (e) {
      Sentry.captureException(e);
      setError(userFacingError(e, 'Couldn’t add those verses.'));
    }
  }, [openUserTopic, refreshOpenUserTopic]);

  /** Re-run the Scripture search for this topic and add anything new. */
  const refillOpenTopic = useCallback(async () => {
    if (!openUserTopic) return;
    setLoading(true);
    try {
      const added = await seedFromScripture(openUserTopic);
      await refreshOpenUserTopic();
      if (!added) {
        setError(null);
        setNotice(`Scripture search found nothing for “${titleCaseName(openUserTopic.name)}”.`);
      } else {
        setNotice(null);
      }
    } catch (e) {
      Sentry.captureException(e);
      setError(userFacingError(e, 'Couldn’t fill that topic.'));
    } finally {
      setLoading(false);
    }
  }, [openUserTopic, refreshOpenUserTopic, seedFromScripture]);

  const removeRefFromTopic = useCallback(
    async (refId: string) => {
      if (!openUserTopic) return;
      try {
        const appDb = await getAppDb();
        await removeUserTopicRef(appDb, refId);
        await refreshOpenUserTopic();
      } catch (e) {
        Sentry.captureException(e);
        setError(userFacingError(e, 'Couldn’t remove that verse.'));
      }
    },
    [openUserTopic, refreshOpenUserTopic]
  );

  const deleteOpenUserTopic = useCallback(async () => {
    if (!openUserTopic) return;
    try {
      const appDb = await getAppDb();
      await deleteUserTopic(appDb, openUserTopic.id);
      setOpenTopic(null);
      setOpenUserTopic(null);
      setTopicsTick((t) => t + 1);
    } catch (e) {
      Sentry.captureException(e);
      setError(userFacingError(e, 'Couldn’t delete that topic.'));
    }
  }, [openUserTopic]);

  // Once per topic: a topic like GOD renders thousands of verse rows, and
  // rebuilding this set for each of them would be pure waste.
  const emphasis = useMemo(
    () => (openTopic ? emphasisStems(openTopic.name, openTopic.roots) : new Set<string>()),
    [openTopic]
  );

  const rows: Row[] = useMemo(() => {
    if (openTopic) {
      const out: Row[] = [];
      if (openTopic.note?.summary) {
        out.push({ kind: 'note', id: 'note', summary: openTopic.note.summary });
      }
      if (openTopic.roots.length) {
        out.push({ kind: 'roots', id: 'roots', roots: openTopic.roots });
      }
      // A curated topic owns its contents, so the actions that change them sit
      // at the top of it rather than hiding behind a long scroll.
      if (openUserTopic) {
        if (notice) {
          out.push({ kind: 'hint', id: 'topic-notice', text: notice });
        }
        if (!openTopic.entries.some((e) => e.refs.length)) {
          out.push({
            kind: 'hint',
            id: 'empty-hint',
            text: 'No verses in this topic. Scripture search found nothing for this name — add verses by selecting them anywhere in the app, then returning here.',
          });
        } else {
          out.push({
            kind: 'hint',
            id: 'seeded-hint',
            text: 'Gathered from Scripture search. Long-press any verse to drop it from this topic.',
          });
        }
        if (basketCount > 0) {
          out.push({
            kind: 'topicAction',
            id: 'act-add',
            action: 'addBasket',
            label: `Add ${basketCount} verse${basketCount === 1 ? '' : 's'} from your basket`,
          });
        }
        out.push({
          kind: 'topicAction',
          id: 'act-refill',
          action: 'refill',
          label: 'Fill from Scripture search',
        });
        out.push({
          kind: 'topicAction',
          id: 'act-del',
          action: 'delete',
          label: 'Delete this topic',
        });
      }
      for (const entry of openTopic.entries) {
        if (entry.refs.length === 0) continue;
        if (entry.label) {
          out.push({ kind: 'entryLabel', id: `l-${entry.id}`, label: entry.label });
        }
        for (const [i, r] of entry.refs.entries()) {
          out.push({
            kind: 'ref',
            id: `r-${entry.id}-${i}`,
            bookId: r.bookId,
            chapter: r.chapter,
            verse: r.verseStart,
            isWholeChapter: r.isWholeChapter,
            inherited: r.inheritedBook,
            text: r.text,
            refId: openUserTopic ? r.sourceRef : undefined,
          });
        }
      }
      return out;
    }
    const out: Row[] = [];
    const trimmed = query.trim();

    // Searching is already a filter — imposing a second structure on a short
    // result list would only get in the way.
    if (trimmed) {
      // Yours first: a topic you built is a stronger answer to what you typed
      // than an 1897 editorial heading that merely shares a prefix.
      for (const t of userTopics) {
        out.push({
          kind: 'topic',
          id: `u-${t.id}`,
          topic: userTopicToSummary(t),
          userTopic: t,
        });
      }
      for (const t of topics) out.push({ kind: 'topic', id: `t-${t.id}`, topic: t });

      // The whole point of the feature: "sit" isn't in Nave's, so offer to make
      // it rather than leaving a dead end.
      if (topicSlug(trimmed) && !userTopics.some((t) => t.slug === topicSlug(trimmed))) {
        out.push({ kind: 'createTopic', id: 'create', name: trimmed });
      }
      return out;
    }

    // Shortcuts first, unlabelled: the rows are recognisable on sight, and a
    // heading would only explain what the reader can already see.
    for (const t of featured) out.push({ kind: 'topic', id: `f-${t.id}`, topic: t });


    // Then the whole index, A-Z. The gap between the two groups is the
    // separator — no rule, no card, no filled header.
    //
    // Curated topics are interleaved here rather than pushed into a section of
    // their own: a topic you made is a topic, and finding it under S with the
    // rest is the point. The "Yours" tag on the row carries the distinction.
    const indexed: { summary: TopicSummary; mine?: UserTopic }[] = [
      ...topics.map((t) => ({ summary: t })),
      ...userTopics.map((t) => ({ summary: userTopicToSummary(t), mine: t })),
    ].sort((a, b) =>
      a.summary.name.localeCompare(b.summary.name, undefined, { sensitivity: 'base' })
    );

    let letter = '';
    for (const entry of indexed) {
      const name = entry.summary.name;
      const initial = /^[A-Za-z]/.test(name) ? name[0].toUpperCase() : '#';
      if (initial !== letter) {
        out.push({ kind: 'letter', id: `L-${initial}`, letter: initial });
        letter = initial;
      }
      out.push(
        entry.mine
          ? {
              kind: 'topic',
              id: `u-${entry.mine.id}`,
              topic: entry.summary,
              userTopic: entry.mine,
            }
          : { kind: 'topic', id: `t-${entry.summary.id}`, topic: entry.summary }
      );
    }
    return out;
  }, [openTopic, openUserTopic, notice, basketCount, topics, userTopics, featured, query]);

  const letterIndex = useMemo(() => {
    const map = new Map<string, number>();
    rows.forEach((row, index) => {
      if (row.kind === 'letter') map.set(row.letter, index);
    });
    return map;
  }, [rows]);

  const availableLetters = useMemo(() => new Set(letterIndex.keys()), [letterIndex]);

  const showAlphabetRail = !openTopic && !query.trim() && availableLetters.size > 0;

  const jumpToLetter = useCallback(
    (letter: string) => {
      const index = letterIndex.get(letter);
      if (index == null) return;
      listRef.current?.scrollToIndex({ index, animated: true });
    },
    [letterIndex]
  );

  const renderItem = ({ item }: ListRenderItemInfo<Row>) => {
    if (item.kind === 'letter') {
      return (
        <Text
          style={{
            paddingHorizontal: space[5],
            // The generous top gap is what divides the shortcuts from the
            // alphabet, and each letter run from the next.
            paddingTop: space[6],
            paddingBottom: space[2],
            color: colors.inkFaint,
            fontFamily: fonts.uiMedium,
            fontSize: 12,
            letterSpacing: 1.2,
          }}>
          {item.letter}
        </Text>
      );
    }

    if (item.kind === 'topic') {
      const t = item.topic;
      const mine = item.userTopic;
      return (
        <Pressable
          onPress={() => (mine ? void openUser(mine) : void open(t.name))}
          style={({ pressed }) => [
            styles.topicRow,
            { borderBottomColor: colors.line, opacity: pressed ? 0.55 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`${t.name}, ${t.refCount} references${mine ? ', your topic' : ''}`}>
          <Text style={{ flex: 1, color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 15 }}>
            {mine ? titleCaseName(t.name) : t.name}
          </Text>
          {mine ? (
            // Curated topics sit in the same list as Nave's, so they need a mark
            // that says which is which without shouting.
            <Text
              style={{
                marginRight: 8,
                color: colors.accent,
                fontFamily: fonts.ui,
                fontSize: 11,
              }}>
              Yours
            </Text>
          ) : null}
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.mono, fontSize: 12 }}>
            {t.refCount}
          </Text>
        </Pressable>
      );
    }

    if (item.kind === 'hint') {
      return (
        <Text
          style={{
            paddingVertical: space[3],
            color: colors.inkMuted,
            fontFamily: fonts.ui,
            fontSize: 13,
            lineHeight: 19,
          }}>
          {item.text}
        </Text>
      );
    }

    if (item.kind === 'createTopic') {
      return (
        <Pressable
          onPress={() => void createAndOpen(item.name)}
          style={({ pressed }) => [
            styles.topicRow,
            { borderBottomColor: colors.line, opacity: pressed ? 0.55 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`Create a topic called ${titleCaseName(item.name)}`}>
          <Text style={{ flex: 1, color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 15 }}>
            {/* Show the name that will actually be stored, so the button and
                the resulting topic agree. */}
            Create “{titleCaseName(item.name)}”
          </Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
            New topic
          </Text>
        </Pressable>
      );
    }

    if (item.kind === 'topicAction') {
      const destructive = item.action === 'delete';
      return (
        <Pressable
          onPress={() => {
            if (item.action === 'delete') void deleteOpenUserTopic();
            else if (item.action === 'refill') void refillOpenTopic();
            else void addBasketToTopic();
          }}
          style={({ pressed }) => [
            styles.topicRow,
            { borderBottomColor: colors.line, opacity: pressed ? 0.55 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={item.label}>
          <Text
            style={{
              flex: 1,
              color: destructive ? colors.accent : colors.ink,
              fontFamily: fonts.uiMedium,
              fontSize: 14,
            }}>
            {item.label}
          </Text>
        </Pressable>
      );
    }

    if (item.kind === 'note') {
      return (
        <View style={[styles.noteBlock, { borderBottomColor: colors.line }]}>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
            Study note · AI-generated, reviewed
          </Text>
          <Text
            style={{
              marginTop: 8,
              color: colors.inkMuted,
              fontFamily: fonts.ui,
              fontSize: 15,
              lineHeight: 22,
            }}>
            {item.summary}
          </Text>
        </View>
      );
    }

    if (item.kind === 'roots') {
      return (
        <View style={[styles.rootsBlock, { borderBottomColor: colors.line }]}>
          <Pressable
            onPress={() => setRootsOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: rootsOpen }}
            accessibilityLabel={`Original language roots, ${rootsOpen ? 'expanded' : 'collapsed'}`}>
            <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
              {rootsOpen ? 'Hide roots' : 'Roots'}
              {rootsOpen ? '' : ` · ${item.roots.map((r) => r.transliteration || r.strongsNumber).join(', ')}`}
            </Text>
          </Pressable>

          {rootsOpen
            ? item.roots.map((r) => (
                <View key={r.strongsNumber} style={{ marginTop: space[3] }}>
                  <Text>
                    {/* Literata carries the Hebrew/Greek; it is the reading face. */}
                    <Text style={{ color: colors.ink, fontFamily: fonts.reading, fontSize: 17 }}>
                      {r.lemma ?? r.strongsNumber}
                    </Text>
                    {r.transliteration ? (
                      <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13 }}>
                        {'  '}
                        {r.transliteration}
                      </Text>
                    ) : null}
                    <Text style={{ color: colors.accent, fontFamily: fonts.mono, fontSize: 11 }}>
                      {'  '}
                      {r.strongsNumber}
                    </Text>
                  </Text>

                  {r.definition ? (
                    <Text
                      style={{
                        marginTop: 2,
                        color: colors.inkMuted,
                        fontFamily: fonts.ui,
                        fontSize: 13,
                        lineHeight: 19,
                      }}>
                      {r.definition}
                    </Text>
                  ) : null}

                  {r.renderings.length ? (
                    <Text
                      style={{
                        marginTop: 2,
                        color: colors.inkMuted,
                        fontFamily: fonts.ui,
                        fontSize: 13,
                      }}>
                      Also rendered: {r.renderings.join(', ')}
                    </Text>
                  ) : null}
                </View>
              ))
            : null}

          {rootsOpen ? (
            <Text
              style={{
                marginTop: space[3],
                color: colors.inkFaint,
                fontFamily: fonts.ui,
                fontSize: 11,
                lineHeight: 16,
              }}>
              Strong&apos;s roots found in these passages. Renderings are from the Berean Standard
              Bible, which carries the word tagging — the verses below are King James.
            </Text>
          ) : null}
        </View>
      );
    }

    if (item.kind === 'entryLabel') {
      return (
        <Text
          style={{
            paddingHorizontal: space[5],
            paddingTop: space[4],
            paddingBottom: 6,
            color: colors.inkMuted,
            fontFamily: fonts.uiMedium,
            fontSize: 12,
            letterSpacing: 0.5,
          }}>
          {item.label.toUpperCase()}
        </Text>
      );
    }

    // A reference row. Whole-chapter references have no single verse to select,
    // so they read as a pointer rather than a basket-able passage.
    const selected =
      item.verse != null &&
      basketHas({ bookId: item.bookId, chapter: item.chapter, verse: item.verse });
    const label = item.isWholeChapter
      ? `${formatReference(item.bookId, item.chapter, 1).replace(/:1$/, '')} (whole chapter)`
      : formatReference(item.bookId, item.chapter, item.verse ?? 1);

    const expanded = peekTarget?.id === item.id;
    const window = expanded ? peek : null;

    return (
      <View style={[styles.refRow, { borderBottomColor: colors.line }]}>
        <Pressable
          disabled={item.verse == null}
          onPress={() =>
            item.verse != null &&
            toggleRef({ bookId: item.bookId, chapter: item.chapter, verse: item.verse })
          }
          hitSlop={8}
          accessibilityRole={item.verse == null ? 'text' : 'checkbox'}
          accessibilityState={{ checked: selected }}>
          <View style={[styles.check, { borderColor: selected ? colors.accent : colors.line }]}>
            {selected ? <Check size={14} color={colors.accent} strokeWidth={2.4} /> : null}
          </View>
        </Pressable>
        <Pressable
          style={{ flex: 1 }}
          onPress={() => {
            if (item.verse == null) return;
            const verse = item.verse;
            setPeekTarget((cur) =>
              cur?.id === item.id
                ? null
                : { id: item.id, bookId: item.bookId, chapter: item.chapter, verse }
            );
          }}
          onLongPress={() => {
            // Only a curated topic's own rows can be removed — Nave's is a
            // fixed 1897 index and editing it would be a lie about the source.
            if (item.refId) void removeRefFromTopic(item.refId);
          }}
          delayLongPress={400}
          disabled={item.verse == null}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Hide passage context' : 'Show passage context'}
          accessibilityHint={item.refId ? 'Long-press to remove from this topic' : undefined}>
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>{label}</Text>
          {window?.verses.length ? (
            <View style={{ marginTop: 8 }}>
              {window.book?.setting ? (
                <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginBottom: 8 }}>
                  {window.book.setting}
                </Text>
              ) : null}
              {window.spokenByJesus ? (
                <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginBottom: 6 }}>
                  Spoken by Jesus
                </Text>
              ) : null}
              {window.verses.map((v) => {
                const focus = v.verse === window.focusVerse;
                return (
                  <Text
                    key={v.verse}
                    style={{
                      marginTop: 4,
                      color: focus ? colors.ink : colors.inkMuted,
                      fontFamily: fonts.reading,
                      fontSize: 15,
                      lineHeight: 22,
                      borderLeftWidth: focus ? 2 : 0,
                      borderLeftColor: colors.accent,
                      paddingLeft: focus ? 8 : 0,
                    }}>
                    <Text style={{ fontFamily: fonts.mono, color: colors.accent, fontSize: 11 }}>
                      {v.verse}{' '}
                    </Text>
                    {v.text}
                  </Text>
                );
              })}
              <Pressable
                onPress={() => openReader(item.bookId, item.chapter, item.verse)}
                hitSlop={8}
                style={{ marginTop: 10 }}>
                <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13 }}>
                  Open in reader
                </Text>
              </Pressable>
            </View>
          ) : item.text ? (
            <Text
              style={{
                marginTop: 4,
                color: colors.inkMuted,
                fontFamily: fonts.reading,
                fontSize: 15,
                lineHeight: 22,
              }}>
              {splitEmphasis(item.text, emphasis).map((seg, i) =>
                seg.emphasis ? (
                  <Text
                    key={i}
                    style={{ color: colors.ink, fontFamily: fonts.readingItalic }}>
                    {seg.text}
                  </Text>
                ) : (
                  <Text key={i}>{seg.text}</Text>
                )
              )}
            </Text>
          ) : null}
        </Pressable>
        {/* Removal needs to be visible. Long-press alone is undiscoverable —
            there is no way to tell a removable row from a fixed Nave's one. */}
        {item.refId ? (
          <Pressable
            onPress={() => item.refId && void removeRefFromTopic(item.refId)}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Remove ${label} from this topic`}
            style={({ pressed }) => [styles.removeRef, { opacity: pressed ? 0.5 : 1 }]}>
            <X size={15} color={colors.inkFaint} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {openTopic ? (
        <Pressable
          onPress={() => {
            setOpenTopic(null);
            setOpenUserTopic(null);
          }}
          style={styles.backRow}
          accessibilityRole="button"
          accessibilityLabel="Back to topics">
          <ChevronLeft size={18} color={colors.inkMuted} strokeWidth={2} />
          <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
            {/* Topics created before names were title-cased are still stored
                lowercase; present them properly rather than migrating rows. */}
            {openUserTopic ? titleCaseName(openTopic.name) : openTopic.name}
          </Text>
          {/* Provenance, not decoration: a topic the user built must never be
              labelled as Nave's 1897 index. */}
          <Text
            style={{
              marginLeft: 'auto',
              color: colors.inkFaint,
              fontFamily: fonts.ui,
              fontSize: 11,
            }}>
            {openUserTopic ? 'Your topic' : 'Nave’s'}
          </Text>
        </Pressable>
      ) : null}

      {loading ? (
        // The skeleton has no gutter of its own; without this its bars ran
        // edge to edge while every real row sits inside the page margin.
        <View style={styles.skeletonPad}>
          <VerseListSkeleton />
        </View>
      ) : error ? (
        <EmptyState title="Topics unavailable" body={error} />
      ) : rows.length === 0 ? (
        // Only when there is genuinely nothing to show. Keying this off
        // `topics.length` as well used to swallow the "Create …" row in exactly
        // the case it exists for — a word Nave's has no entry for.
        <EmptyState
          title="No topics found"
          body={
            query.trim()
              ? `Nothing in Nave’s index matches “${query.trim()}”.`
              : 'The topical index is empty.'
          }
        />
      ) : (
        <View style={styles.listWrap}>
          <FlashList
            ref={listRef}
            data={rows}
            keyExtractor={(r) => r.id}
            getItemType={(r) => r.kind}
            renderItem={renderItem}
            keyboardShouldPersistTaps="handled"
            // The A-Z rail is the scroll affordance here; Android's native thumb
            // draws in the platform accent (orange on Samsung) right beside it.
            showsVerticalScrollIndicator={false}
            onViewableItemsChanged={onViewableItemsChanged}
            viewabilityConfig={VIEWABILITY}
            contentContainerStyle={showAlphabetRail ? styles.listWithRail : undefined}
          />
          {showAlphabetRail ? (
            <AlphabetRail available={availableLetters} onJump={jumpToLetter} />
          ) : null}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  skeletonPad: { paddingHorizontal: space[5], paddingTop: space[2] },
  root: { flex: 1, minHeight: 0 },
  listWrap: { flex: 1, minHeight: 0 },
  // Clears the rail's letters at rest. The drag pill is wider still, but it
  // only exists while a finger is down, when nobody is reading the row under it.
  listWithRail: { paddingRight: 30 },
  rootsBlock: {
    paddingHorizontal: space[5],
    paddingTop: space[3],
    paddingBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space[5],
    paddingVertical: space[3],
  },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[5],
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  removeRef: {
    paddingLeft: 10,
    paddingTop: 2,
    alignSelf: 'flex-start',
  },
  refRow: {
    flexDirection: 'row',
    gap: space[3],
    paddingHorizontal: space[5],
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  check: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  noteBlock: {
    paddingHorizontal: space[5],
    paddingTop: space[4],
    paddingBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
