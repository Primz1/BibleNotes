import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { FlashList, type FlashListRef, type ListRenderItemInfo } from '@shopify/flash-list';
import { Check, ChevronLeft } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import * as Sentry from '@sentry/react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { VerseListSkeleton } from '@/src/components/Skeleton';
import { getStudyDb } from '@/src/database/study/schema';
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
import { userFacingError } from '@/src/utils/userFacingError';

/** Rows count as visible once half of them are on screen. */
const VIEWABILITY = { itemVisiblePercentThreshold: 50 };

type Props = {
  /** Shared with the word-study box above, so one query drives both. */
  query: string;
};

type Row =
  | { kind: 'letter'; id: string; letter: string }
  | { kind: 'topic'; id: string; topic: TopicSummary }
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

  const toggleRef = useBasketStore((s) => s.toggleRef);
  const basketHas = useBasketStore((s) => s.hasRef);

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
      try {
        const db = await getStudyDb();
        const rows = query.trim() ? await searchTopics(db, query) : await listTopics(db);
        if (!cancelled) setTopics(rows);
      } catch (e) {
        if (__DEV__) console.error('[topics]', e);
        Sentry.captureException(e);
        if (!cancelled) setError(userFacingError(e, 'Couldn’t load topics.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query]);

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
          });
        }
      }
      return out;
    }
    const out: Row[] = [];

    // Searching is already a filter — imposing a second structure on a short
    // result list would only get in the way.
    if (query.trim()) {
      for (const t of topics) out.push({ kind: 'topic', id: `t-${t.id}`, topic: t });
      return out;
    }

    // Shortcuts first, unlabelled: the rows are recognisable on sight, and a
    // heading would only explain what the reader can already see.
    for (const t of featured) out.push({ kind: 'topic', id: `f-${t.id}`, topic: t });

    // Then the whole index, A-Z. The gap between the two groups is the
    // separator — no rule, no card, no filled header.
    let letter = '';
    for (const t of topics) {
      const initial = /^[A-Z]/.test(t.name) ? t.name[0] : '#';
      if (initial !== letter) {
        out.push({ kind: 'letter', id: `L-${initial}`, letter: initial });
        letter = initial;
      }
      out.push({ kind: 'topic', id: `t-${t.id}`, topic: t });
    }
    return out;
  }, [openTopic, topics, featured, query]);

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
            paddingHorizontal: space[4],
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
      return (
        <Pressable
          onPress={() => void open(t.name)}
          style={({ pressed }) => [
            styles.topicRow,
            { borderBottomColor: colors.line, opacity: pressed ? 0.55 : 1 },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`${t.name}, ${t.refCount} references`}>
          <Text style={{ flex: 1, color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 15 }}>
            {t.name}
          </Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.mono, fontSize: 12 }}>
            {t.refCount}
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
            paddingHorizontal: space[4],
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
          disabled={item.verse == null}
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Hide passage context' : 'Show passage context'}>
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
      </View>
    );
  };

  return (
    <View style={styles.root}>
      {openTopic ? (
        <Pressable
          onPress={() => setOpenTopic(null)}
          style={styles.backRow}
          accessibilityRole="button"
          accessibilityLabel="Back to topics">
          <ChevronLeft size={18} color={colors.inkMuted} strokeWidth={2} />
          <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
            {openTopic.name}
          </Text>
          <Text style={{ marginLeft: 'auto', color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
            Nave’s
          </Text>
        </Pressable>
      ) : null}

      {loading ? (
        <VerseListSkeleton />
      ) : error ? (
        <EmptyState title="Topics unavailable" body={error} />
      ) : rows.length === 0 || (!openTopic && topics.length === 0) ? (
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
  root: { flex: 1, minHeight: 0 },
  listWrap: { flex: 1, minHeight: 0 },
  // Clears the rail's letters at rest. The drag pill is wider still, but it
  // only exists while a finger is down, when nobody is reading the row under it.
  listWithRail: { paddingRight: 30 },
  rootsBlock: {
    paddingHorizontal: space[4],
    paddingTop: space[3],
    paddingBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: space[4],
    paddingVertical: space[3],
  },
  topicRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[4],
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  refRow: {
    flexDirection: 'row',
    gap: space[3],
    paddingHorizontal: space[4],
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
    paddingHorizontal: space[4],
    paddingTop: space[4],
    paddingBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
