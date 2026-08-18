import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { Check, ChevronLeft } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getBibleDb } from '@/src/database/bible';
import { getChapterVerseCount } from '@/src/database/bible/queries';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { BOOKS, getBookById } from '@/src/utils/bookNames';

/**
 * Rows of breathing room above the remembered book when the picker opens.
 * Landing it at the very top reads as "the list starts here"; a few rows down
 * reads as "here's where you were", with context above it.
 */
const LEAD_ROWS = 3;

const GRID_COLUMNS = 5;

type Step = 'book' | 'chapter' | 'verse';

type Props = {
  visible: boolean;
  /** Book to mark as remembered and scroll near. */
  lastBookId: number;
  /** Highlighted when the grid for its book is shown. */
  currentBookId: number;
  currentChapter: number;
  /** Verse counts vary by translation, so the grid is built per translation. */
  translation: string;
  onClose: () => void;
  onSelect: (bookId: number, chapter: number, verse?: number) => void;
};

/**
 * Book → chapter → verse, in one virtualized sheet.
 *
 * Replaces the old picker, which mapped 66 books into a ScrollView and had no
 * verse step. Every list here is a FlashList: the book list is long, and the
 * grids reach 150 cells in Psalm 119.
 */
export function PassagePicker({
  visible,
  lastBookId,
  currentBookId,
  currentChapter,
  translation,
  onClose,
  onSelect,
}: Props) {
  const { colors } = useTheme();
  const [step, setStep] = useState<Step>('book');
  const [pickedBook, setPickedBook] = useState<number | null>(null);
  const [pickedChapter, setPickedChapter] = useState<number | null>(null);
  const [verseCount, setVerseCount] = useState(0);

  const bookListRef = useRef<FlashListRef<(typeof BOOKS)[number]>>(null);

  // Reopening always starts at the book list; leaving it on a half-finished
  // chapter grid from last time would be disorienting.
  useEffect(() => {
    if (!visible) return;
    setStep('book');
    setPickedBook(null);
    setPickedChapter(null);
  }, [visible]);

  const lastBookIndex = useMemo(
    () => BOOKS.findIndex((b) => b.id === lastBookId),
    [lastBookId]
  );

  /**
   * Put the remembered book a few rows down. Scrolling to `index - LEAD_ROWS`
   * needs no measurement pass and clamps naturally: near the top of the list
   * it becomes 0, and FlashList already refuses to overscroll at the end.
   */
  const restoreBookScroll = useCallback(() => {
    if (lastBookIndex < LEAD_ROWS) return;
    bookListRef.current?.scrollToIndex({
      index: lastBookIndex - LEAD_ROWS,
      animated: false,
    });
  }, [lastBookIndex]);

  const openChapters = useCallback((bookId: number) => {
    setPickedBook(bookId);
    setStep('chapter');
  }, []);

  const openVerses = useCallback(
    async (bookId: number, chapter: number) => {
      setPickedChapter(chapter);
      setStep('verse');
      setVerseCount(0);
      try {
        const db = await getBibleDb();
        setVerseCount(await getChapterVerseCount(db, bookId, chapter, translation));
      } catch {
        // A failed count leaves an empty grid with a working "whole chapter"
        // action, which is still a usable way out.
        setVerseCount(0);
      }
    },
    [translation]
  );

  const back = useCallback(() => {
    if (step === 'verse') {
      setStep('chapter');
      return;
    }
    if (step === 'chapter') {
      setStep('book');
      return;
    }
    onClose();
  }, [onClose, step]);

  const title =
    step === 'book'
      ? 'Choose book'
      : step === 'chapter'
        ? (getBookById(pickedBook ?? 0)?.name ?? 'Chapter')
        : `${getBookById(pickedBook ?? 0)?.name ?? ''} ${pickedChapter ?? ''}`;

  const chapterCount = getBookById(pickedBook ?? 0)?.chapterCount ?? 0;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={back}>
      <SafeAreaView
        style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space[3] }}
        edges={['top', 'bottom']}>
        <View style={[styles.header, { borderBottomColor: colors.line }]}>
          <Pressable
            onPress={back}
            hitSlop={10}
            style={styles.headerBack}
            accessibilityRole="button"
            accessibilityLabel={step === 'book' ? 'Close' : 'Back'}>
            {step !== 'book' ? (
              <ChevronLeft size={20} color={colors.inkMuted} strokeWidth={2} />
            ) : null}
            <Text
              numberOfLines={1}
              style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 18 }}>
              {title}
            </Text>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Done</Text>
          </Pressable>
        </View>

        {step === 'book' ? (
          <FlashList
            ref={bookListRef}
            data={BOOKS}
            keyExtractor={(b) => String(b.id)}
            onLoad={restoreBookScroll}
            contentContainerStyle={{ paddingHorizontal: space[5], paddingBottom: space[5] }}
            renderItem={({ item }) => {
              const remembered = item.id === lastBookId;
              return (
                <Pressable
                  onPress={() => openChapters(item.id)}
                  style={({ pressed }) => [
                    styles.bookRow,
                    { borderBottomColor: colors.line, opacity: pressed ? 0.55 : 1 },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={
                    remembered ? `${item.name}, last read` : item.name
                  }>
                  <Text
                    style={{
                      color: remembered ? colors.accent : colors.ink,
                      fontFamily: remembered ? fonts.uiSemiBold : fonts.uiMedium,
                      fontSize: 16,
                    }}>
                    {item.name}
                  </Text>
                  {remembered ? (
                    <Check size={16} color={colors.accent} strokeWidth={2.2} />
                  ) : (
                    <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12 }}>
                      {item.testament}
                    </Text>
                  )}
                </Pressable>
              );
            }}
          />
        ) : null}

        {step === 'chapter' && pickedBook != null ? (
          <FlashList
            data={Array.from({ length: chapterCount }, (_, i) => i + 1)}
            keyExtractor={(n) => String(n)}
            numColumns={GRID_COLUMNS}
            contentContainerStyle={{ padding: space[4] }}
            renderItem={({ item: n }) => (
              <View style={styles.cellWrap}>
                <NumeralCell
                  label={String(n)}
                  current={n === currentChapter && pickedBook === currentBookId}
                  onPress={() => void openVerses(pickedBook, n)}
                  accessibilityLabel={`Chapter ${n}`}
                />
              </View>
            )}
          />
        ) : null}

        {step === 'verse' && pickedBook != null && pickedChapter != null ? (
          <FlashList
            data={Array.from({ length: verseCount }, (_, i) => i + 1)}
            keyExtractor={(n) => String(n)}
            numColumns={GRID_COLUMNS}
            contentContainerStyle={{ padding: space[4] }}
            ListEmptyComponent={
              <Text
                style={{
                  color: colors.inkFaint,
                  fontFamily: fonts.ui,
                  padding: space[4],
                }}>
                Couldn&apos;t read the verse list for this chapter.
              </Text>
            }
            renderItem={({ item: n }) => (
              <View style={styles.cellWrap}>
                <NumeralCell
                  label={String(n)}
                  current={false}
                  onPress={() => onSelect(pickedBook, pickedChapter, n)}
                  accessibilityLabel={`Verse ${n}`}
                />
              </View>
            )}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

/**
 * A tappable numeral sitting in space.
 *
 * No box, border or fill — the target comes from padding, and "current" is
 * shown by colouring the numeral and placing a small accent dot beneath it.
 */
function NumeralCell({
  label,
  current,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  current: boolean;
  onPress: () => void;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.cell, { opacity: pressed ? 0.45 : 1 }]}
      accessibilityRole="button"
      accessibilityState={{ selected: current }}
      accessibilityLabel={accessibilityLabel}>
      <Text
        style={{
          color: current ? colors.accent : colors.ink,
          fontFamily: current ? fonts.uiSemiBold : fonts.ui,
          fontSize: 17,
        }}>
        {label}
      </Text>
      {current ? (
        <View style={[styles.currentDot, { backgroundColor: colors.accent }]} />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
    paddingHorizontal: space[5],
    paddingBottom: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerBack: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    minWidth: 0,
  },
  bookRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 15,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  // Padding alone makes the 48pt target; nothing is drawn around it.
  cellWrap: { flex: 1, alignItems: 'center', paddingVertical: 6 },
  cell: { height: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  currentDot: { width: 4, height: 4, borderRadius: 2, marginTop: 3 },
});
