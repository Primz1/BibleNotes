import { useCallback, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import { BookmarkPlus, CornerDownLeft, Share2, Shuffle, X } from 'lucide-react-native';
import * as Sentry from '@sentry/react-native';

import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { getBibleDb } from '@/src/database/bible';
import { getCrossReferences, type VerseRow } from '@/src/database/bible/queries';
import {
  formatVerseRanges,
  selectedVersesInOrder,
  useVerseSelectionStore,
} from '@/src/features/bible/verseSelectionStore';
import { useBasketStore } from '@/src/features/study/basketStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { getBookById } from '@/src/utils/bookNames';

type Props = {
  bookId: number;
  chapter: number;
  /** Rows for the visible chapter, so actions can read verse text. */
  verses: VerseRow[];
  /** Present only inside a note's split view. */
  onInsertVerse?: (label: string) => void;
  onNavigate: (bookId: number, chapter: number, verse: number) => void;
};

/**
 * Actions for a verse selection.
 *
 * Mounted once by the reader and hidden when nothing is selected, so tapping
 * verses never mounts or unmounts it — it just reads the count.
 *
 * Everything here routes into systems that already exist: the study basket,
 * the note insert callback, the cross-reference table. No second capture
 * pipeline.
 */
export function VerseSelectionBar({
  bookId,
  chapter,
  verses,
  onInsertVerse,
  onNavigate,
}: Props) {
  const { colors } = useTheme();
  const selected = useVerseSelectionStore((s) => s.verses);
  const clear = useVerseSelectionStore((s) => s.clear);
  const addItem = useBasketStore((s) => s.addItem);
  const [sheet, setSheet] = useState<{ title: string; actions: ActionSheetItem[] } | null>(
    null
  );

  const picked = selectedVersesInOrder(selected);
  const book = getBookById(bookId);
  const label = picked.length
    ? `${book?.name ?? ''} ${chapter}:${formatVerseRanges(picked)}`
    : '';

  const selectedText = useCallback(
    () =>
      picked
        .map((v) => {
          const row = verses.find((r) => r.verse === v);
          return row ? `${v} ${row.text}` : null;
        })
        .filter(Boolean)
        .join('\n'),
    [picked, verses]
  );

  const addToBasket = useCallback(() => {
    for (const verse of picked) {
      addItem({ ref: { bookId, chapter, verse } });
    }
    clear();
  }, [addItem, bookId, chapter, clear, picked]);

  const insertIntoNote = useCallback(() => {
    if (!onInsertVerse) return;
    // One labelled reference for the whole run reads better in a note than
    // one ribbon per verse.
    onInsertVerse(label);
    clear();
  }, [clear, label, onInsertVerse]);

  const shareSelection = useCallback(async () => {
    try {
      await Share.share({ message: `${label}\n\n${selectedText()}` });
    } catch (e) {
      Sentry.captureException(e);
    }
  }, [label, selectedText]);

  const showCrossRefs = useCallback(async () => {
    // Cross-references are per verse; use the first selected one so the list
    // stays a list rather than a merge of six unrelated sets.
    const verse = picked[0];
    if (verse === undefined) return;
    try {
      const db = await getBibleDb();
      const rows = await getCrossReferences(db, bookId, chapter, verse);
      const actions: ActionSheetItem[] = rows.slice(0, 8).map((r) => {
        const target = getBookById(r.to_book);
        const range =
          r.to_verse_end && r.to_verse_end !== r.to_verse_start
            ? `${r.to_verse_start}-${r.to_verse_end}`
            : `${r.to_verse_start}`;
        return {
          label: `${target?.name ?? '?'} ${r.to_chapter}:${range}`,
          onPress: () => {
            clear();
            onNavigate(r.to_book, r.to_chapter, r.to_verse_start);
          },
        };
      });
      setSheet({
        title: `Cross-references · ${book?.name ?? ''} ${chapter}:${verse}`,
        actions: actions.length
          ? actions
          : [{ label: 'None recorded for this verse', muted: true, onPress: () => {} }],
      });
    } catch (e) {
      Sentry.captureException(e);
      setSheet({
        title: 'Cross-references',
        actions: [{ label: 'Couldn’t load cross-references', muted: true, onPress: () => {} }],
      });
    }
  }, [book?.name, bookId, chapter, clear, onNavigate, picked]);

  return (
    <>
      {picked.length > 0 ? (
        <Animated.View
          entering={FadeInDown.duration(140)}
          exiting={FadeOutDown.duration(120)}
          style={[
            styles.bar,
            { backgroundColor: colors.surface, borderTopColor: colors.line },
          ]}>
          <View style={styles.labelRow}>
            <Text
              numberOfLines={1}
              style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 13 }}>
              {label}
            </Text>
            <Pressable
              onPress={clear}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear selection">
              <X size={17} color={colors.inkMuted} strokeWidth={2} />
            </Pressable>
          </View>

          <View style={styles.actions}>
            <BarAction
              icon={<BookmarkPlus size={17} color={colors.accent} strokeWidth={1.9} />}
              label="Study"
              tint={colors.accent}
              onPress={addToBasket}
            />
            {onInsertVerse ? (
              <BarAction
                icon={<CornerDownLeft size={17} color={colors.ink} strokeWidth={1.9} />}
                label="Insert"
                tint={colors.ink}
                onPress={insertIntoNote}
              />
            ) : null}
            <BarAction
              icon={<Shuffle size={17} color={colors.ink} strokeWidth={1.9} />}
              label="Refs"
              tint={colors.ink}
              onPress={() => void showCrossRefs()}
            />
            <BarAction
              icon={<Share2 size={17} color={colors.ink} strokeWidth={1.9} />}
              label="Share"
              tint={colors.ink}
              onPress={() => void shareSelection()}
            />
          </View>
        </Animated.View>
      ) : null}

      <ActionSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        title={sheet?.title}
        actions={sheet?.actions ?? []}
      />
    </>
  );
}

function BarAction({
  icon,
  label,
  tint,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  tint: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.action, { opacity: pressed ? 0.6 : 1 }]}>
      {icon}
      <Text style={{ color: tint, fontFamily: fonts.uiMedium, fontSize: 11 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    paddingHorizontal: space[4],
    paddingTop: space[2],
    paddingBottom: space[2],
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: space[2],
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  actions: { flexDirection: 'row', gap: space[2] },
  action: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 7,
    borderRadius: radius.button,
  },
});
