import { useCallback, useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInDown, FadeOutDown } from 'react-native-reanimated';
import {
  BookmarkPlus,
  CornerDownLeft,
  NotebookPen,
  Share2,
  Shuffle,
  X,
} from 'lucide-react-native';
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
import { undoBasketInsert, type InsertResult } from '@/src/features/study/insertBasket';
import { sendVersesToNote } from '@/src/features/study/sendVersesToNote';
import { UndoToast } from '@/src/features/study/UndoToast';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { getBookById } from '@/src/utils/bookNames';

type Props = {
  bookId: number;
  chapter: number;
  /** Rows for the visible chapter, so actions can read verse text. */
  verses: VerseRow[];
  /** Present only inside a note's split view — appends to the note being edited. */
  onInsertVerse?: (label: string) => void;
  onNavigate: (bookId: number, chapter: number, verse: number) => void;
};

/**
 * Actions for a verse selection.
 *
 * Visual language follows 21st.dev ActionToolbar: one shared-border dock with
 * rounded inner buttons, primary action tinted, secondaries quiet. Church Notes
 * tokens only — no purple chrome, no floating FAB blob.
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
  const [undo, setUndo] = useState<InsertResult | null>(null);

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

  const sendToNote = useCallback(async () => {
    if (onInsertVerse) {
      onInsertVerse(label);
      clear();
      return;
    }
    try {
      const result = await sendVersesToNote(
        picked.map((verse) => ({ bookId, chapter, verse })),
        label
      );
      clear();
      if (result) setUndo(result);
    } catch (e) {
      Sentry.captureException(e);
    }
  }, [bookId, chapter, clear, label, onInsertVerse, picked]);

  const shareSelection = useCallback(async () => {
    try {
      await Share.share({ message: `${label}\n\n${selectedText()}` });
    } catch (e) {
      Sentry.captureException(e);
    }
  }, [label, selectedText]);

  const showCrossRefs = useCallback(async () => {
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

  const noteLabel = onInsertVerse ? 'Insert' : 'Note';
  const noteIcon = onInsertVerse ? (
    <CornerDownLeft size={18} color={colors.accentStrong} strokeWidth={2} />
  ) : (
    <NotebookPen size={18} color={colors.accentStrong} strokeWidth={2} />
  );

  return (
    <>
      {picked.length > 0 ? (
        <Animated.View
          entering={FadeInDown.duration(160)}
          exiting={FadeOutDown.duration(120)}
          style={styles.dockWrap}
          pointerEvents="box-none">
          <View
            style={[
              styles.dock,
              {
                backgroundColor: colors.surface,
                borderColor: colors.line,
              },
            ]}>
            <View style={styles.metaRow}>
              <Text
                numberOfLines={1}
                style={{
                  flex: 1,
                  color: colors.ink,
                  fontFamily: fonts.uiSemiBold,
                  fontSize: 13,
                }}>
                {label}
              </Text>
              {picked.length > 1 ? (
                <View style={[styles.countPill, { backgroundColor: colors.surfaceSunken }]}>
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.mono, fontSize: 11 }}>
                    {picked.length}
                  </Text>
                </View>
              ) : null}
              <Pressable
                onPress={clear}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear selection"
                style={({ pressed }) => [
                  styles.clearBtn,
                  { opacity: pressed ? 0.5 : 1 },
                ]}>
                <X size={16} color={colors.inkMuted} strokeWidth={2} />
              </Pressable>
            </View>

            <View
              style={[
                styles.toolbar,
                {
                  backgroundColor: colors.surfaceSunken,
                  borderColor: colors.line,
                },
              ]}>
              <DockAction
                icon={noteIcon}
                label={noteLabel}
                primary
                onPress={() => void sendToNote()}
              />
              <View style={[styles.sep, { backgroundColor: colors.line }]} />
              <DockAction
                icon={<BookmarkPlus size={17} color={colors.inkMuted} strokeWidth={1.9} />}
                label="Study"
                onPress={addToBasket}
              />
              <DockAction
                icon={<Shuffle size={17} color={colors.inkMuted} strokeWidth={1.9} />}
                label="Refs"
                onPress={() => void showCrossRefs()}
              />
              <DockAction
                icon={<Share2 size={17} color={colors.inkMuted} strokeWidth={1.9} />}
                label="Share"
                onPress={() => void shareSelection()}
              />
            </View>
          </View>
        </Animated.View>
      ) : null}

      <UndoToast
        visible={undo !== null}
        message={undo ? `Saved to ${undo.noteTitle}` : ''}
        onUndo={() => {
          if (undo) void undoBasketInsert(undo);
          setUndo(null);
        }}
        onDismiss={() => setUndo(null)}
      />

      <ActionSheet
        visible={sheet !== null}
        onClose={() => setSheet(null)}
        title={sheet?.title}
        actions={sheet?.actions ?? []}
      />
    </>
  );
}

function DockAction({
  icon,
  label,
  primary = false,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  primary?: boolean;
  onPress: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.action,
        primary && styles.actionPrimary,
        primary && { backgroundColor: colors.accentTint },
        { opacity: pressed ? 0.6 : 1 },
      ]}>
      {icon}
      <Text
        numberOfLines={1}
        style={{
          color: primary ? colors.accentStrong : colors.inkMuted,
          fontFamily: primary ? fonts.uiSemiBold : fonts.uiMedium,
          fontSize: 11,
        }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  dockWrap: {
    paddingHorizontal: space[3],
    paddingBottom: space[2],
    paddingTop: space[1],
  },
  dock: {
    borderRadius: radius.card + 4,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[3],
    paddingTop: space[2],
    paddingBottom: space[2],
    gap: space[2],
    // Soft lift without multi-layer purple glow — one quiet shadow.
    shadowColor: '#1A1613',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    paddingHorizontal: 2,
  },
  countPill: {
    minWidth: 22,
    height: 20,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  clearBtn: {
    width: 28,
    height: 28,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'stretch',
    borderRadius: radius.button + 2,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 3,
    gap: 2,
  },
  sep: {
    width: StyleSheet.hairlineWidth,
    alignSelf: 'stretch',
    marginVertical: 6,
  },
  action: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 9,
    borderRadius: radius.button,
  },
  actionPrimary: {
    flex: 1.45,
    paddingHorizontal: space[2],
  },
});
