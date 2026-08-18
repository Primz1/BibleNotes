import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { Check, ChevronLeft } from 'lucide-react-native';
import * as Sentry from '@sentry/react-native';

import { EmptyState } from '@/src/components/EmptyState';
import { VerseListSkeleton } from '@/src/components/Skeleton';
import { getBibleDb } from '@/src/database/bible';
import { getStudyDb } from '@/src/database/study/schema';
import {
  getTopicRefs,
  listTopics,
  searchTopics,
  type TopicResult,
  type TopicSummary,
} from '@/src/database/study/queries';
import { useBasketStore } from '@/src/features/study/basketStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { formatReference } from '@/src/utils/bookNames';
import { userFacingError } from '@/src/utils/userFacingError';

type Props = {
  /** Shared with the word-study box above, so one query drives both. */
  query: string;
};

type Row =
  | { kind: 'intro'; id: string }
  | { kind: 'topic'; id: string; topic: TopicSummary }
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
  const [topics, setTopics] = useState<TopicSummary[]>([]);
  const [openTopic, setOpenTopic] = useState<TopicResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const toggleRef = useBasketStore((s) => s.toggleRef);
  const basketHas = useBasketStore((s) => s.hasRef);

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

  // Typing again returns to the list rather than stranding you inside a topic.
  useEffect(() => {
    setOpenTopic(null);
  }, [query]);

  const open = useCallback(async (name: string) => {
    setLoading(true);
    setError(null);
    try {
      const [studyDb, bibleDb] = await Promise.all([getStudyDb(), getBibleDb()]);
      setOpenTopic(await getTopicRefs(studyDb, bibleDb, name));
    } catch (e) {
      if (__DEV__) console.error('[topic]', e);
      Sentry.captureException(e);
      setError(userFacingError(e, 'Couldn’t open that topic.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const rows: Row[] = (() => {
    if (openTopic) {
      const out: Row[] = [];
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
    const out: Row[] = [{ kind: 'intro', id: 'intro' }];
    for (const t of topics) out.push({ kind: 'topic', id: `t-${t.id}`, topic: t });
    return out;
  })();

  const renderItem = ({ item }: ListRenderItemInfo<Row>) => {
    if (item.kind === 'intro') {
      return (
        <View style={{ paddingHorizontal: space[4], paddingTop: space[3], paddingBottom: space[2] }}>
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 13, lineHeight: 19 }}>
            {query.trim()
              ? `Topics matching “${query.trim()}”`
              : 'Browse topics from Nave’s Topical Bible — an 1897 index of where subjects appear in Scripture.'}
          </Text>
        </View>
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

    return (
      <Pressable
        disabled={item.verse == null}
        onPress={() =>
          item.verse != null &&
          toggleRef({ bookId: item.bookId, chapter: item.chapter, verse: item.verse })
        }
        style={[styles.refRow, { borderBottomColor: colors.line }]}
        accessibilityRole={item.verse == null ? 'text' : 'checkbox'}
        accessibilityState={{ checked: selected }}>
        <View style={[styles.check, { borderColor: selected ? colors.accent : colors.line }]}>
          {selected ? <Check size={14} color={colors.accent} strokeWidth={2.4} /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>{label}</Text>
          {item.text ? (
            <Text
              style={{
                marginTop: 4,
                color: colors.inkMuted,
                fontFamily: fonts.reading,
                fontSize: 15,
                lineHeight: 22,
              }}>
              {item.text}
            </Text>
          ) : null}
        </View>
      </Pressable>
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
        <FlashList
          data={rows}
          keyExtractor={(r) => r.id}
          getItemType={(r) => r.kind}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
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
});
