import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSharedValue } from 'react-native-reanimated';
import {
  FlashList,
  type FlashListRef,
  type ListRenderItemInfo,
} from '@shopify/flash-list';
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
  getRedLetterForChapter,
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
import { useReaderPrefsStore } from '@/src/features/bible/readerPrefs';
import {
  DEFAULT_TRANSLATION,
  getTranslation,
  INTERLINEAR_TRANSLATION,
  isKnownTranslation,
  supportsRedLetter,
} from '@/src/features/bible/translations';
import { PassagePicker } from '@/src/features/bible/PassagePicker';
import { TranslationPicker } from '@/src/features/bible/TranslationPicker';
import { VerseNoteBacklinks, VerseRowView } from '@/src/features/bible/VerseRowView';
import {
  SCRUBBER_IDLE_FADE_MS,
  VerseScrubber,
} from '@/src/features/bible/VerseScrubber';
import { VerseSelectionBar } from '@/src/features/bible/VerseSelectionBar';
import { useReaderJumpStore } from '@/src/features/bible/readerJumpStore';
import { useVerseSelectionStore } from '@/src/features/bible/verseSelectionStore';
import { InterlinearVerseBlock } from '@/src/features/interlinear/InterlinearVerseBlock';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { getBookById } from '@/src/utils/bookNames';
import { scaled, useLayoutScale } from '@/src/utils/scale';
import { userFacingError } from '@/src/utils/userFacingError';

type Props = {
  compact?: boolean;
  onInsertVerse?: (label: string) => void;
};

/** Everything a chapter load depends on, as one comparable value. */
function passageKey(
  bookId: number,
  chapter: number,
  translation: string,
  interlinear: boolean
): string {
  return `${bookId}:${chapter}:${translation}:${interlinear ? 'int' : 'lin'}`;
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
  const verseTarget = useBibleStore((s) => s.verse);
  const clearVerseTarget = useBibleStore((s) => s.clearVerseTarget);
  const nextChapter = useBibleStore((s) => s.nextChapter);
  const prevChapter = useBibleStore((s) => s.prevChapter);
  const previousTranslationId = useReaderPrefsStore((s) => s.previousTranslationId);
  const setPreviousTranslationId = useReaderPrefsStore((s) => s.setPreviousTranslationId);
  const rememberPosition = useReaderPrefsStore((s) => s.rememberPosition);
  const rememberTranslation = useReaderPrefsStore((s) => s.rememberTranslation);
  const lastBookId = useReaderPrefsStore((s) => s.lastBookId);
  const redLetterEnabled = useReaderPrefsStore((s) => s.redLetterEnabled);
  const toggleVerseSelection = useVerseSelectionStore((s) => s.toggle);
  const selectOnlyVerse = useVerseSelectionStore((s) => s.selectOnly);
  const syncSelectionChapter = useVerseSelectionStore((s) => s.syncChapter);
  const clearVerseSelection = useVerseSelectionStore((s) => s.clear);
  const selectionCount = useVerseSelectionStore((s) => s.verses.size);
  const pendingJump = useReaderJumpStore((s) => s.pending);
  const consumeJump = useReaderJumpStore((s) => s.consumeJump);

  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [wordsByVerse, setWordsByVerse] = useState<Map<number, VerseWord[]>>(new Map());
  const [notesByVerse, setNotesByVerse] = useState<Map<number, NoteHit[]>>(new Map());
  /** verse -> spans. Absent verse = no words of Christ; null = whole verse. */
  const [redByVerse, setRedByVerse] = useState<Map<number, string | null>>(new Map());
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
  /**
   * A verse to scroll to once the current chapter has loaded. `mark` is false
   * when we're only restoring the reading position — switching to interlinear
   * shouldn't look like the user selected something.
   */
  const [pendingVerse, setPendingVerse] = useState<{ verse: number; mark: boolean } | null>(
    null
  );
  /** Topmost verse currently on screen, kept so a mode switch can return to it. */
  const topVerseRef = useRef<number | null>(null);
  /** Briefly washed after a jump, so the eye finds the verse it asked for. */
  const [highlightVerse, setHighlightVerse] = useState<number | null>(null);
  const [selectedVerse, setSelectedVerse] = useState<VerseRow | null>(null);
  const [translationOpen, setTranslationOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const verseListRef = useRef<FlashListRef<VerseRow>>(null);
  const interlinearListRef = useRef<FlashListRef<InterlinearVerse>>(null);
  /** 0–1 scroll position, shared with the scrubber thumb. */
  const scrollFraction = useSharedValue(0);
  const scrubbing = useSharedValue(false);
  /** Drives the scrubber's fade — true while scrolling, false shortly after. */
  const scrollActive = useSharedValue(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadSeqRef = useRef(0);
  /**
   * What `verses`/`interlinearVerses` currently hold — the passage they were
   * actually loaded for, not the one being asked for. A pending scroll can
   * only be honoured once the two agree; see the pending-verse effect.
   */
  const loadedForRef = useRef<string | null>(null);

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
    const runId = ++loadSeqRef.current;
    const isCurrentLoad = () => loadSeqRef.current === runId;

    setLoading(true);
    setLoadError(null);
    try {
      const db = await getBibleDb();
      const rows = await getVerses(db, { translation, bookId, chapter });
      let nextInterlinearVerses: InterlinearVerse[] = [];

      if (interlinear) {
        try {
          const idb = await getInterlinearDb();
          nextInterlinearVerses = await getInterlinearChapter(idb, bookId, chapter);
        } catch (e) {
          if (__DEV__) console.error(e);
        }
      }

      if (!isCurrentLoad()) return;

      // Set from this load's own closure, so it always describes the rows
      // being committed on the next line rather than whatever the reader has
      // since been asked to show.
      loadedForRef.current = passageKey(bookId, chapter, translation, interlinear);
      setVerses(rows);
      setWordsByVerse(new Map());
      setNotesByVerse(new Map());
      setRedByVerse(new Map());
      setInterlinearVerses(interlinear ? nextInterlinearVerses : []);
      setLoading(false);

      const wordsPromise =
        translation === 'BSB' && rows.length
          ? getVerseWordsForIds(
              db,
              rows.map((r) => r.id)
            ).catch((e) => {
              if (__DEV__) console.error(e);
              return new Map<number, VerseWord[]>();
            })
          : Promise.resolve(new Map<number, VerseWord[]>());

      // One chapter-scoped query, next to the verse fetch — never per verse.
      const redPromise =
        redLetterEnabled && supportsRedLetter(translation)
          ? getRedLetterForChapter(db, bookId, chapter, translation).catch((e) => {
              // Reading must not break because red-letter is unavailable, but this
              // must not be silent either: swallowing it is how a stale extracted
              // database shipped looking like "red-letter simply doesn't work".
              if (__DEV__) console.error('[red-letter]', e);
              Sentry.captureException(e);
              return new Map<number, string | null>();
            })
          : Promise.resolve(new Map<number, string | null>());

      const notesPromise = getAppDb()
        .then((appDb) => listNotesForChapter(appDb, bookId, chapter))
        .catch((e) => {
          if (__DEV__) console.error(e);
          return new Map<number, NoteHit[]>();
        });

      const [words, red, notes] = await Promise.all([
        wordsPromise,
        redPromise,
        notesPromise,
      ]);
      if (!isCurrentLoad()) return;
      setWordsByVerse(words);
      setRedByVerse(red);
      setNotesByVerse(notes);
    } catch (e) {
      if (!isCurrentLoad()) return;
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      // A failed load still settles this passage: without it a pending scroll
      // would wait forever for rows that are never coming.
      loadedForRef.current = passageKey(bookId, chapter, translation, interlinear);
      setVerses([]);
      setWordsByVerse(new Map());
      setNotesByVerse(new Map());
      setRedByVerse(new Map());
      setInterlinearVerses([]);
      setLoadError(userFacingError(e, 'Couldn’t load this chapter. Try again.'));
      setLoading(false);
    }
  }, [bookId, chapter, translation, interlinear, redLetterEnabled]);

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

  /**
   * Interlinear forces the base translation to BSB for alignment, so leaving
   * it has to put back whatever was being read beforehand — otherwise the
   * reader silently strands you on BSB. The captured value deliberately wins
   * over any manual translation change made *inside* interlinear.
   */
  const enterInterlinear = useCallback(() => {
    setPreviousTranslationId(translation);
    // Come back to the same passage rather than the top of the chapter.
    if (topVerseRef.current != null) {
      setPendingVerse({ verse: topVerseRef.current, mark: false });
    }
    setInterlinear(true);
    if (translation !== INTERLINEAR_TRANSLATION) setTranslation(INTERLINEAR_TRANSLATION);
  }, [setPreviousTranslationId, setTranslation, translation]);

  const exitInterlinear = useCallback(() => {
    if (topVerseRef.current != null) {
      setPendingVerse({ verse: topVerseRef.current, mark: false });
    }
    setInterlinear(false);
    const restore =
      previousTranslationId && isKnownTranslation(previousTranslationId)
        ? previousTranslationId
        : DEFAULT_TRANSLATION;
    setPreviousTranslationId(null);
    // Book and chapter are untouched, so the reader holds its place.
    if (restore !== translation) setTranslation(restore);
  }, [previousTranslationId, setPreviousTranslationId, setTranslation, translation]);

  const toggleInterlinear = useCallback(() => {
    if (interlinear) {
      exitInterlinear();
      return;
    }
    if (!interlinearAvailable) {
      setDownloadErrorMsg(null);
      setDownloadPromptOpen(true);
      return;
    }
    enterInterlinear();
  }, [enterInterlinear, exitInterlinear, interlinear, interlinearAvailable]);

  const startInterlinearDownload = useCallback(async () => {
    setDownloadErrorMsg(null);
    setDownloadProgress({ phase: 'downloading', progress: 0 });
    try {
      await downloadInterlinearDb((p) => setDownloadProgress(p));
      setInterlinearAvailable(true);
      setDownloadPromptOpen(false);
      // Same capture as the toggle path, so a first-run download still restores.
      enterInterlinear();
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      setDownloadErrorMsg(
        userFacingError(e, 'Couldn’t download interlinear data. Check your connection and try again.')
      );
    } finally {
      setDownloadProgress(null);
    }
  }, [enterInterlinear]);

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

  const toggleSelect = useCallback(
    (verse: number) => toggleVerseSelection(bookId, chapter, verse),
    [bookId, chapter, toggleVerseSelection]
  );

  const renderVerseRow = useCallback(
    ({ item: row }: ListRenderItemInfo<VerseRow>) => (
      <VerseRowView
        row={row}
        words={wordsByVerse.get(row.id)}
        notes={notesByVerse.get(row.verse) ?? []}
        compact={compact}
        onToggleSelect={toggleSelect}
        onLongPress={setSelectedVerse}
        onOpenNote={openNote}
        highlighted={highlightVerse === row.verse}
        redSpans={redByVerse.has(row.verse) ? redByVerse.get(row.verse) : undefined}
      />
    ),
    [wordsByVerse, notesByVerse, compact, openNote, toggleSelect, highlightVerse, redByVerse]
  );

  /**
   * Remember the first verse on screen. Switching to interlinear rebuilds the
   * list from scratch, which used to dump the reader back at verse 1 — losing
   * the passage the user was actually reading.
   */
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { item: unknown }[] }) => {
      const first = viewableItems[0]?.item as { verse?: number } | undefined;
      if (first?.verse != null) topVerseRef.current = first.verse;
    },
    []
  );

  /** Drives the scrubber thumb from ordinary scrolling. */
  const onListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      // A scrub already moved the thumb; the resulting scroll must not fight it.
      if (scrubbing.value) return;
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const travel = contentSize.height - layoutMeasurement.height;
      scrollFraction.value =
        travel > 0 ? Math.min(1, Math.max(0, contentOffset.y / travel)) : 0;

      // Show the thumb while scrolling, then let it fade back out.
      scrollActive.value = true;
      if (idleTimer.current) clearTimeout(idleTimer.current);
      idleTimer.current = setTimeout(() => {
        scrollActive.value = false;
      }, SCRUBBER_IDLE_FADE_MS);
    },
    [scrollFraction, scrubbing, scrollActive]
  );

  useEffect(() => {
    return () => {
      if (idleTimer.current) clearTimeout(idleTimer.current);
    };
  }, []);

  // A new chapter starts at the top, so the thumb belongs there too.
  useEffect(() => {
    scrollFraction.value = 0;
  }, [bookId, chapter, translation, interlinear, scrollFraction]);

  // Changing passage genuinely starts at the top; only a mode switch restores.
  useEffect(() => {
    topVerseRef.current = null;
  }, [bookId, chapter]);

  // Selection belongs to one chapter; moving away drops it.
  useEffect(() => {
    syncSelectionChapter(bookId, chapter);
  }, [bookId, chapter, syncSelectionChapter]);

  // Back clears an active verse selection before it leaves the reader —
  // undoing the last thing you did, rather than exiting the screen with
  // verses still selected behind you.
  useEffect(() => {
    if (selectionCount === 0) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      clearVerseSelection();
      return true;
    });
    return () => sub.remove();
  }, [selectionCount, clearVerseSelection]);

  // Remember the reading position; the store debounces the actual write.
  // Translation is skipped while interlinear is on, so its forced BSB base
  // never becomes the translation the app reopens in.
  useEffect(() => {
    rememberPosition(bookId, chapter);
    if (!interlinear) rememberTranslation(translation);
  }, [bookId, chapter, translation, interlinear, rememberPosition, rememberTranslation]);

  // A verse asked for through the address (`setPassage(book, chapter, verse)`)
  // becomes an ordinary pending jump. Before the address carried a verse, every
  // reference opened its chapter at verse 1, which reads as "my verse didn't
  // resolve" for anything that isn't verse 1.
  useEffect(() => {
    if (verseTarget == null) return;
    setPendingVerse({ verse: verseTarget, mark: true });
    clearVerseTarget();
  }, [verseTarget, clearVerseTarget]);

  // A verse picked in the picker can only be scrolled to once its chapter has
  // actually loaded, so the request is parked until `verses` catches up.
  //
  // `loading` alone is not that signal. The interlinear toggle sets the request
  // in the same batch that switches mode, so this effect runs in that render
  // alongside the one that kicks off the reload — reading a `loading` that is
  // still false and rows that still belong to the previous mode. It consumed
  // the request there, found nothing to scroll to, and dropped it, which is why
  // switching to interlinear landed back at verse 1. The other callers only
  // escape that by setting the request from an effect, one render later.
  // So wait for the loaded rows to describe the passage being asked for, and
  // leave the request pending until they do.
  useEffect(() => {
    if (pendingVerse == null || loading) return;
    if (loadedForRef.current !== passageKey(bookId, chapter, translation, interlinear)) return;
    const { verse: target, mark } = pendingVerse;
    setPendingVerse(null);
    const index = interlinear
      ? interlinearVerses.findIndex((v) => v.verse === target)
      : verses.findIndex((v) => v.verse === target);
    if (index < 0) return;
    if (interlinear) {
      interlinearListRef.current?.scrollToIndex({ index, animated: false });
    } else {
      verseListRef.current?.scrollToIndex({ index, animated: false });
    }
    if (mark) setHighlightVerse(target);
  }, [
    pendingVerse,
    loading,
    interlinear,
    verses,
    interlinearVerses,
    bookId,
    chapter,
    translation,
  ]);

  // Study / Search "Open in reader" — apply after the target chapter is loaded
  // (and after syncChapter has cleared any prior selection).
  useEffect(() => {
    if (!pendingJump || loading) return;
    if (pendingJump.bookId !== bookId || pendingJump.chapter !== chapter) return;
    const jump = consumeJump();
    if (!jump) return;
    setPendingVerse({ verse: jump.verse, mark: true });
    if (jump.select) selectOnlyVerse(jump.bookId, jump.chapter, jump.verse);
  }, [pendingJump, loading, bookId, chapter, consumeJump, selectOnlyVerse]);

  // The mark is a pointer, not a state worth keeping.
  useEffect(() => {
    if (highlightVerse == null) return;
    const id = setTimeout(() => setHighlightVerse(null), 1800);
    return () => clearTimeout(id);
  }, [highlightVerse]);

  const seekVerse = useCallback((index: number) => {
    verseListRef.current?.scrollToIndex({ index, animated: false });
  }, []);

  const seekInterlinear = useCallback((index: number) => {
    interlinearListRef.current?.scrollToIndex({ index, animated: false });
  }, []);

  return (
    <View style={[styles.wrap, { backgroundColor: colors.bg }]}>
      {!compact ? (
        <View style={styles.header}>
          <Pressable
            onPress={() => {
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
              {/* The translation has its own button beside this; naming it here
                  too printed "WEB" twice in one row. */}
              {book?.name} {chapter}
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
        <View style={styles.listArea}>
          <FlashList
            ref={interlinearListRef}
            data={interlinearVerses}
            keyExtractor={(iv) => iv.ref}
            contentContainerStyle={{ paddingHorizontal: space[5], paddingBottom: 80 }}
            onScroll={onListScroll}
            scrollEventThrottle={16}
            onViewableItemsChanged={onViewable}
            // The scrubber is the single scroll affordance; two indicators down
            // the same edge is the regression this replaces.
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, marginTop: 24 }}>
                No interlinear text for this chapter.
              </Text>
            }
            renderItem={renderInterlinearRow}
          />
          <VerseScrubber
            count={interlinearVerses.length}
            fraction={scrollFraction}
            dragging={scrubbing}
            visible={scrollActive}
            onSeek={seekInterlinear}
            labelForIndex={(i) => String(interlinearVerses[i]?.verse ?? i + 1)}
          />
        </View>
      ) : (
        <View style={styles.listArea}>
          <FlashList
            ref={verseListRef}
            data={verses}
            keyExtractor={(v) => String(v.id)}
            contentContainerStyle={{ paddingHorizontal: space[5], paddingBottom: 80 }}
            onScroll={onListScroll}
            scrollEventThrottle={16}
            onViewableItemsChanged={onViewable}
            // The scrubber is the single scroll affordance; two indicators down
            // the same edge is the regression this replaces.
            showsVerticalScrollIndicator={false}
            ListEmptyComponent={
              <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, marginTop: 24 }}>
                No verses found for this translation.
              </Text>
            }
            renderItem={renderVerseRow}
          />
          <VerseScrubber
            count={verses.length}
            fraction={scrollFraction}
            dragging={scrubbing}
            visible={scrollActive}
            onSeek={seekVerse}
            labelForIndex={(i) => String(verses[i]?.verse ?? i + 1)}
          />
        </View>
      )}

      <VerseSelectionBar
        bookId={bookId}
        chapter={chapter}
        verses={verses}
        onInsertVerse={onInsertVerse}
        onNavigate={(nextBook, nextChapter, verse) => {
          setPassage(nextBook, nextChapter);
          setPendingVerse({ verse, mark: true });
        }}
      />

      {/* Same ground as the page: a second surface colour here read as a band
          stacked on top of the floating tab bar. The hairline is enough. */}
      <View style={[styles.pager, { borderTopColor: colors.line }]}>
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

      <PassagePicker
        visible={pickerOpen}
        lastBookId={lastBookId}
        currentBookId={bookId}
        currentChapter={chapter}
        translation={translation}
        onClose={() => setPickerOpen(false)}
        onSelect={(nextBook, nextChapter, verse) => {
          setPassage(nextBook, nextChapter);
          setPickerOpen(false);
          // The chapter has to load before there's a row to scroll to.
          setPendingVerse(verse != null ? { verse, mark: true } : null);
        }}
      />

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
  /** Positioning context for the scrubber rail overlaid on the list. */
  listArea: { flex: 1, minHeight: 0 },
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
    // Same 20pt gutter as the verses beneath it.
    paddingHorizontal: space[5],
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
