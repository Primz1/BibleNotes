import { useCallback, useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { ChevronDown, ChevronLeft, ChevronRight, Search } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';

import { InkSpinner } from '@/src/components/InkSpinner';
import { ThemeToggle } from '@/src/components/ThemeToggle';
import { getAppDb } from '@/src/database';
import {
  listNotesForChapter,
  type NoteHit,
} from '@/src/database/app/references';
import { getBibleDb } from '@/src/database/bible';
import {
  getVerseWordsForIds,
  getVerses,
  type VerseRow,
  type VerseWord,
} from '@/src/database/bible/queries';
import { getInterlinearDb } from '@/src/database/interlinear';
import {
  downloadInterlinearDb,
  isInterlinearDbDownloaded,
  type InterlinearDownloadProgress,
} from '@/src/database/interlinear/download';
import {
  getInterlinearChapter,
  type InterlinearVerse,
} from '@/src/database/interlinear/queries';
import { useBibleStore } from '@/src/features/bible/store';
import { getTranslation } from '@/src/features/bible/translations';
import { TranslationPicker } from '@/src/features/bible/TranslationPicker';
import { InterlinearVerseBlock } from '@/src/features/interlinear/InterlinearVerseBlock';
import { TaggedVerseText } from '@/src/features/lexicon/TaggedVerseText';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { BOOKS, getBookById } from '@/src/utils/bookNames';
import { scaled, useLayoutScale } from '@/src/utils/scale';
import { userFacingError } from '@/src/utils/userFacingError';

type Props = {
  compact?: boolean;
  onInsertVerse?: (label: string) => void;
};

function VerseNoteBacklinks({
  notes,
  compact,
  onOpenNote,
}: {
  notes: NoteHit[];
  compact: boolean;
  onOpenNote: (noteId: string) => void;
}) {
  const { colors } = useTheme();
  if (!notes.length) return null;

  if (compact) {
    const label =
      notes.length === 1
        ? `Your note · ${notes[0].title}`
        : `${notes.length} notes on this verse`;
    return (
      <Pressable
        onPress={() => onOpenNote(notes[0].noteId)}
        hitSlop={6}
        style={{ marginTop: 4, marginLeft: 22 }}>
        <Text
          style={{ color: colors.accent, fontFamily: fonts.ui, fontSize: 12 }}
          numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  }

  return (
    <View style={{ marginTop: 6, marginLeft: 22, gap: 4 }}>
      {notes.slice(0, 4).map((n) => (
        <Pressable key={n.noteId} onPress={() => onOpenNote(n.noteId)} hitSlop={4}>
          <Text
            style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 12 }}
            numberOfLines={1}>
            Your notes · {n.title}
          </Text>
        </Pressable>
      ))}
      {notes.length > 4 ? (
        <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 11 }}>
          +{notes.length - 4} more
        </Text>
      ) : null}
    </View>
  );
}

export function BibleReader({ compact = false, onInsertVerse }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const { headerIcon } = useLayoutScale();
  /** Slightly under Notes header icons so chapter title keeps room. */
  const actionIcon = Math.round(headerIcon * 0.88);
  const bookId = useBibleStore((s) => s.bookId);
  const chapter = useBibleStore((s) => s.chapter);
  const translation = useBibleStore((s) => s.translation);
  const setTranslation = useBibleStore((s) => s.setTranslation);
  const setPassage = useBibleStore((s) => s.setPassage);
  const nextChapter = useBibleStore((s) => s.nextChapter);
  const prevChapter = useBibleStore((s) => s.prevChapter);

  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [wordsByVerse, setWordsByVerse] = useState<Map<number, VerseWord[]>>(new Map());
  const [notesByVerse, setNotesByVerse] = useState<Map<number, NoteHit[]>>(new Map());
  const [interlinear, setInterlinear] = useState(false);
  const [interlinearVerses, setInterlinearVerses] = useState<InterlinearVerse[]>([]);
  const [interlinearAvailable, setInterlinearAvailable] = useState(() =>
    isInterlinearDbDownloaded()
  );
  const [downloadPromptOpen, setDownloadPromptOpen] = useState(false);
  const [downloadProgress, setDownloadProgress] =
    useState<InterlinearDownloadProgress | null>(null);
  const [downloadErrorMsg, setDownloadErrorMsg] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerBook, setPickerBook] = useState<number | null>(null);
  const [selectedVerse, setSelectedVerse] = useState<VerseRow | null>(null);
  const [translationOpen, setTranslationOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const book = getBookById(bookId);
  const hasLexicon = translation === 'BSB';

  const openNote = useCallback(
    (noteId: string) => {
      setSelectedVerse(null);
      router.push(`/note/${noteId}`);
    },
    [router]
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const db = await getBibleDb();
      const rows = await getVerses(db, { translation, bookId, chapter });
      setVerses(rows);
      if (translation === 'BSB' && rows.length) {
        const map = await getVerseWordsForIds(
          db,
          rows.map((r) => r.id)
        );
        setWordsByVerse(map);
      } else {
        setWordsByVerse(new Map());
      }

      try {
        const appDb = await getAppDb();
        setNotesByVerse(await listNotesForChapter(appDb, bookId, chapter));
      } catch (e) {
        if (__DEV__) console.error(e);
        setNotesByVerse(new Map());
      }

      if (interlinear) {
        try {
          const idb = await getInterlinearDb();
          const iv = await getInterlinearChapter(idb, bookId, chapter);
          setInterlinearVerses(iv);
        } catch (e) {
          if (__DEV__) console.error(e);
          setInterlinearVerses([]);
        }
      } else {
        setInterlinearVerses([]);
      }
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      setVerses([]);
      setWordsByVerse(new Map());
      setNotesByVerse(new Map());
      setInterlinearVerses([]);
      setLoadError(userFacingError(e, 'Couldn’t load this chapter. Try again.'));
    } finally {
      setLoading(false);
    }
  }, [bookId, chapter, translation, interlinear]);

  useEffect(() => {
    void load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        try {
          const appDb = await getAppDb();
          const map = await listNotesForChapter(appDb, bookId, chapter);
          if (!cancelled) setNotesByVerse(map);
        } catch (e) {
          if (__DEV__) console.error(e);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [bookId, chapter])
  );

  const selectedBacklinks = selectedVerse
    ? notesByVerse.get(selectedVerse.verse) ?? []
    : [];

  const toggleInterlinear = useCallback(() => {
    if (interlinear) {
      setInterlinear(false);
      return;
    }
    if (!interlinearAvailable) {
      setDownloadErrorMsg(null);
      setDownloadPromptOpen(true);
      return;
    }
    setInterlinear(true);
    if (translation !== 'BSB') setTranslation('BSB');
  }, [interlinear, interlinearAvailable, translation, setTranslation]);

  const startInterlinearDownload = useCallback(async () => {
    setDownloadErrorMsg(null);
    setDownloadProgress({ phase: 'downloading', progress: 0 });
    try {
      await downloadInterlinearDb((p) => setDownloadProgress(p));
      setInterlinearAvailable(true);
      setDownloadPromptOpen(false);
      setInterlinear(true);
      if (translation !== 'BSB') setTranslation('BSB');
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      setDownloadErrorMsg(
        userFacingError(e, 'Couldn’t download interlinear data. Check your connection and try again.')
      );
    } finally {
      setDownloadProgress(null);
    }
  }, [translation, setTranslation]);

  const renderInterlinearRow = useCallback(
    ({ item: iv }: ListRenderItemInfo<InterlinearVerse>) => {
      const prose = verses.find((v) => v.verse === iv.verse)?.text ?? iv.text;
      const notes = notesByVerse.get(iv.verse) ?? [];
      return (
        <View style={{ paddingVertical: 4 }}>
          <Pressable onLongPress={() => {
            const row = verses.find((v) => v.verse === iv.verse);
            if (row) setSelectedVerse(row);
          }}>
            <InterlinearVerseBlock
              verseNumber={iv.verse}
              english={prose}
              tokens={iv.tokens}
            />
          </Pressable>
          <VerseNoteBacklinks
            notes={notes}
            compact={compact}
            onOpenNote={openNote}
          />
        </View>
      );
    },
    [verses, notesByVerse, compact, openNote]
  );

  const renderVerseRow = useCallback(
    ({ item: row }: ListRenderItemInfo<VerseRow>) => (
      <View style={{ paddingVertical: 6 }}>
        <Pressable
          onLongPress={() => setSelectedVerse(row)}
          onPress={() => {
            if (onInsertVerse && !hasLexicon) {
              onInsertVerse(`${book?.name} ${row.chapter}:${row.verse}`);
            }
          }}>
          <TaggedVerseText
            verseNumber={row.verse}
            text={row.text}
            words={wordsByVerse.get(row.id)}
            fontSize={compact ? 15 : 17}
            lineHeight={compact ? 24 : 28}
          />
        </Pressable>
        <VerseNoteBacklinks
          notes={notesByVerse.get(row.verse) ?? []}
          compact={compact}
          onOpenNote={openNote}
        />
      </View>
    ),
    [wordsByVerse, notesByVerse, compact, openNote, onInsertVerse, hasLexicon, book]
  );

  return (
    <View style={[styles.wrap, { backgroundColor: colors.bg }]}>
      {!compact ? (
        <View style={styles.header}>
          <Pressable
            onPress={() => {
              setPickerBook(null);
              setPickerOpen(true);
            }}
            style={styles.titleBtn}
            hitSlop={8}>
            <Text
              numberOfLines={1}
              style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
              {book?.name} {chapter}
            </Text>
            <ChevronDown size={16} color={colors.inkMuted} />
          </Pressable>
          <View style={styles.headerRight}>
            <Pressable
              onPress={toggleInterlinear}
              hitSlop={12}
              style={styles.headerAction}
              accessibilityLabel="Toggle interlinear"
              accessibilityRole="button">
              <Text
                style={{
                  color: interlinear ? colors.accent : colors.inkMuted,
                  fontFamily: fonts.uiMedium,
                  fontSize: scaled(13),
                }}>
                {interlinear ? 'Interlinear' : 'Linear'}
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setTranslationOpen(true)}
              hitSlop={12}
              style={styles.headerAction}
              accessibilityLabel="Choose translation"
              accessibilityRole="button">
              <Text
                style={{
                  color: colors.accent,
                  fontFamily: fonts.uiMedium,
                  fontSize: scaled(14),
                }}>
                {getTranslation(translation).shortName}
              </Text>
            </Pressable>
            <View style={styles.headerAction}>
              <ThemeToggle size={actionIcon} />
            </View>
            <Pressable
              onPress={() => router.push('/(tabs)/search')}
              hitSlop={12}
              style={styles.headerAction}
              accessibilityLabel="Search"
              accessibilityRole="button">
              <Search size={actionIcon} color={colors.inkMuted} strokeWidth={1.75} />
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={[styles.compactHeader, { borderBottomColor: colors.line }]}>
          <Pressable
            onPress={() => {
              setPickerBook(null);
              setPickerOpen(true);
            }}
            style={styles.compactTitleBtn}
            hitSlop={8}>
            <Text
              numberOfLines={1}
              style={{
                flexShrink: 1,
                color: colors.ink,
                fontFamily: fonts.uiSemiBold,
                fontSize: 15,
              }}>
              {book?.name} {chapter} · {getTranslation(translation).shortName}
            </Text>
            <ChevronDown size={16} color={colors.inkMuted} />
          </Pressable>
          <View style={styles.compactHeaderRight}>
            <Pressable
              onPress={() => setTranslationOpen(true)}
              hitSlop={12}
              style={styles.headerAction}
              accessibilityLabel="Choose translation"
              accessibilityRole="button">
              <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 14 }}>
                {getTranslation(translation).shortName}
              </Text>
            </Pressable>
            <View style={styles.headerAction}>
              <ThemeToggle size={actionIcon} />
            </View>
          </View>
        </View>
      )}

      {hasLexicon && !compact && !interlinear ? (
        <Text
          style={{
            paddingHorizontal: space[5],
            paddingBottom: 6,
            color: colors.inkFaint,
            fontFamily: fonts.ui,
            fontSize: 12,
          }}>
          Tap an underlined word for Strong&apos;s · or switch to Interlinear
        </Text>
      ) : null}

      {interlinear && !compact ? (
        <Text
          style={{
            paddingHorizontal: space[5],
            paddingBottom: 6,
            color: colors.inkFaint,
            fontFamily: fonts.ui,
            fontSize: 12,
          }}>
          Original word → gloss → Strong&apos;s. Tap a cell for the lexicon (offline).
        </Text>
      ) : null}

      {loading ? (
        <View style={styles.centerState}>
          <InkSpinner size={28} color={colors.accent} />
        </View>
      ) : loadError ? (
        <View style={styles.centerState}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, textAlign: 'center' }}>
            Couldn&apos;t load chapter
          </Text>
          <Text
            style={{
              color: colors.inkMuted,
              fontFamily: fonts.ui,
              textAlign: 'center',
              marginTop: 8,
              paddingHorizontal: space[5],
            }}>
            {loadError}
          </Text>
          <Pressable onPress={() => void load()} style={{ marginTop: 16 }}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Try again</Text>
          </Pressable>
        </View>
      ) : interlinear ? (
        <FlashList
          data={interlinearVerses}
          keyExtractor={(iv) => iv.ref}
          contentContainerStyle={{ paddingHorizontal: space[5], paddingBottom: 80 }}
          ListEmptyComponent={
            <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, marginTop: 24 }}>
              No interlinear text for this chapter.
            </Text>
          }
          renderItem={renderInterlinearRow}
        />
      ) : (
        <FlashList
          data={verses}
          keyExtractor={(v) => String(v.id)}
          contentContainerStyle={{ paddingHorizontal: space[5], paddingBottom: 80 }}
          ListEmptyComponent={
            <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, marginTop: 24 }}>
              No verses found for this translation.
            </Text>
          }
          renderItem={renderVerseRow}
        />
      )}

      <View style={[styles.pager, { borderTopColor: colors.line, backgroundColor: colors.surface }]}>
        <Pressable onPress={prevChapter} style={styles.pagerBtn}>
          <ChevronLeft size={16} color={colors.inkMuted} />
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 13 }}>
            Prev
          </Text>
        </Pressable>
        <Pressable onPress={nextChapter} style={styles.pagerBtn}>
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 13 }}>
            Next
          </Text>
          <ChevronRight size={16} color={colors.inkMuted} />
        </Pressable>
      </View>

      <Modal visible={pickerOpen} animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <SafeAreaView
          style={{ flex: 1, backgroundColor: colors.bg, paddingTop: space[3] }}
          edges={['top', 'bottom']}>
          <View style={styles.pickerHeader}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 18 }}>
              {pickerBook ? getBookById(pickerBook)?.name : 'Choose book'}
            </Text>
            <Pressable onPress={() => setPickerOpen(false)}>
              <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Done</Text>
            </Pressable>
          </View>
          {pickerBook == null ? (
            <ScrollView contentContainerStyle={{ padding: space[5], gap: 8 }}>
              {BOOKS.map((b) => (
                <Pressable
                  key={b.id}
                  onPress={() => setPickerBook(b.id)}
                  style={[styles.bookRow, { borderBottomColor: colors.line }]}>
                  <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>{b.name}</Text>
                  <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui }}>{b.testament}</Text>
                </Pressable>
              ))}
            </ScrollView>
          ) : (
            <View style={styles.chapterGrid}>
              {Array.from(
                { length: getBookById(pickerBook)?.chapterCount ?? 0 },
                (_, i) => i + 1
              ).map((n) => (
                <Pressable
                  key={n}
                  onPress={() => {
                    setPassage(pickerBook, n);
                    setPickerOpen(false);
                  }}
                  style={[
                    styles.chapterCell,
                    {
                      backgroundColor: colors.surfaceSunken,
                      borderColor:
                        n === chapter && pickerBook === bookId ? colors.accent : colors.line,
                    },
                  ]}>
                  <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>{n}</Text>
                </Pressable>
              ))}
            </View>
          )}
        </SafeAreaView>
      </Modal>

      <Modal
        visible={!!selectedVerse}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedVerse(null)}>
        <Pressable style={styles.actionBackdrop} onPress={() => setSelectedVerse(null)}>
          <View style={[styles.actionSheet, { backgroundColor: colors.surface }]}>
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, marginBottom: 8 }}>
              {book?.name} {selectedVerse?.chapter}:{selectedVerse?.verse}
            </Text>
            {onInsertVerse && selectedVerse ? (
              <Pressable
                onPress={() => {
                  onInsertVerse(`${book?.name} ${selectedVerse.chapter}:${selectedVerse.verse}`);
                  setSelectedVerse(null);
                }}
                style={styles.actionRow}>
                <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>
                  Insert into current note
                </Text>
              </Pressable>
            ) : null}
            {selectedBacklinks.slice(0, 5).map((n) => (
              <Pressable
                key={n.noteId}
                onPress={() => openNote(n.noteId)}
                style={styles.actionRow}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }} numberOfLines={1}>
                  Open note · {n.title}
                </Text>
              </Pressable>
            ))}
            {!hasLexicon ? (
              <Pressable
                onPress={() => {
                  setTranslation('BSB');
                  setSelectedVerse(null);
                }}
                style={styles.actionRow}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
                  Switch to BSB for word study
                </Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => setSelectedVerse(null)} style={styles.actionRow}>
              <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui }}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <Modal
        visible={downloadPromptOpen}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!downloadProgress) setDownloadPromptOpen(false);
        }}>
        <Pressable
          style={styles.actionBackdrop}
          onPress={() => {
            if (!downloadProgress) setDownloadPromptOpen(false);
          }}>
          <Pressable
            style={[styles.actionSheet, { backgroundColor: colors.surface }]}
            onPress={(e) => e.stopPropagation()}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 16 }}>
              Download interlinear text
            </Text>
            <Text
              style={{
                color: colors.inkMuted,
                fontFamily: fonts.ui,
                fontSize: 13,
                marginTop: 6,
                marginBottom: 4,
              }}>
              Original-language Greek/Hebrew, glosses, and Strong&apos;s numbers for every
              verse — about 90 MB, one-time download, works offline afterward.
            </Text>
            {downloadProgress ? (
              <View style={{ marginTop: 12 }}>
                <View style={styles.progressTrack}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.accent,
                        width: `${Math.max(4, downloadProgress.progress)}%`,
                      },
                    ]}
                  />
                </View>
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontFamily: fonts.ui,
                    fontSize: 12,
                    marginTop: 6,
                  }}>
                  Downloading… {downloadProgress.progress}%
                </Text>
              </View>
            ) : (
              <>
                {downloadErrorMsg ? (
                  <Text
                    style={{
                      color: colors.accent,
                      fontFamily: fonts.ui,
                      fontSize: 12,
                      marginTop: 4,
                      marginBottom: 4,
                    }}>
                    {downloadErrorMsg}
                  </Text>
                ) : null}
                <Pressable onPress={() => void startInterlinearDownload()} style={styles.actionRow}>
                  <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
                    Download now
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setDownloadPromptOpen(false)}
                  style={styles.actionRow}>
                  <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui }}>Not now</Text>
                </Pressable>
              </>
            )}
          </Pressable>
        </Pressable>
      </Modal>

      <TranslationPicker
        visible={translationOpen}
        currentId={translation}
        onSelect={setTranslation}
        onClose={() => setTranslationOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingBottom: space[3],
  },
  titleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
    minWidth: 0,
    marginRight: space[2],
  },
  title: { fontSize: 20, lineHeight: 26, flexShrink: 1 },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    flexShrink: 0,
    marginLeft: space[3],
  },
  headerAction: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  compactHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[4],
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  compactTitleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minWidth: 0,
    marginRight: space[3],
  },
  compactHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    flexShrink: 0,
  },
  pager: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  pagerBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pickerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingVertical: space[3],
  },
  bookRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  chapterGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: space[5],
  },
  chapterCell: {
    width: 48,
    height: 48,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  actionSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: space[5],
    paddingBottom: 36,
  },
  actionRow: { paddingVertical: 14 },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    backgroundColor: 'rgba(120,120,120,0.25)',
  },
  progressFill: { height: 4, borderRadius: 2 },
  centerState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingBottom: 40,
  },
});
