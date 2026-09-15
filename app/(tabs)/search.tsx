import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  Hash,
  Info,
  Library,
  NotebookPen,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';

import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { EmptyState } from '@/src/components/EmptyState';
import { SearchField } from '@/src/components/SearchField';
import { SegmentedControl } from '@/src/components/SegmentedControl';
import { NotesListSkeleton, VerseListSkeleton } from '@/src/components/Skeleton';
import { userFacingError } from '@/src/utils/userFacingError';
import { getAppDb } from '@/src/database';
import { searchAll, type NoteSearchHit, type TagSearchHit } from '@/src/database/app/search';
import { getBibleDb } from '@/src/database/bible';
import {
  getVerses,
  searchVersesDetailed,
  type VerseRow,
  type VerseSearchMode,
} from '@/src/database/bible/queries';
import { useBibleStore } from '@/src/features/bible/store';
import { useReaderJumpStore } from '@/src/features/bible/readerJumpStore';
import { useNotesStore } from '@/src/features/notes/store';
import { StudyPanel } from '@/src/features/study/StudyPanel';
import { useStudyLaunchStore } from '@/src/features/study/studyLaunchStore';
import { sendVersesToNote } from '@/src/features/study/sendVersesToNote';
import { undoBasketInsert, type InsertResult } from '@/src/features/study/insertBasket';
import { UndoToast } from '@/src/features/study/UndoToast';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { formatReference, suggestBooks } from '@/src/utils/bookNames';
import { parseReference } from '@/src/utils/parseReference';
import { scaled } from '@/src/utils/scale';

type SearchMode = 'notes' | 'bible' | 'study';

type Row =
  | { kind: 'header'; id: string; label: string; count: number }
  | { kind: 'note-line'; id: string; text: string }
  | { kind: 'ref'; id: string; label: string; bookId: number; chapter: number; verseStart: number }
  | { kind: 'book'; id: string; bookId: number; name: string; abbreviation: string }
  | ({ kind: 'note' } & NoteSearchHit)
  | ({ kind: 'verse'; listId: string } & VerseRow)
  | ({ kind: 'tag' } & TagSearchHit);

const MODES: { id: SearchMode; label: string }[] = [
  { id: 'notes', label: 'Notes' },
  { id: 'bible', label: 'Bible' },
  { id: 'study', label: 'Study' },
];

/**
 * Shown before anything is typed in Bible mode. Tapping one runs it, so the
 * empty screen demonstrates each kind of query instead of describing them —
 * the same approach as the starter words in word study.
 */
const BIBLE_EXAMPLES = ['John 3:16', 'Psalm 23:1', 'Romans 8:28', 'grace', 'shepherd'];

export default function SearchScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const setFilterTag = useNotesStore((s) => s.setFilterTag);
  const setPassage = useBibleStore((s) => s.setPassage);
  const translation = useBibleStore((s) => s.translation);
  // Study opens first: the topical index is the surface you can browse without
  // already knowing what to look for, so it earns the default over Notes.
  // `useStudyLaunchStore.openSearchStudy` still forces this mode from the
  // lexicon hand-off — now a no-op in the common case rather than a conflict.
  const [mode, setMode] = useState<SearchMode>('study');
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<NoteSearchHit[]>([]);
  const [tags, setTags] = useState<TagSearchHit[]>([]);
  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [refVerses, setRefVerses] = useState<VerseRow[]>([]);
  /** Whether `verses` matched every word typed, or only some of them. */
  const [verseMode, setVerseMode] = useState<VerseSearchMode>('exact');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const [verseSheet, setVerseSheet] = useState<{
    bookId: number;
    chapter: number;
    verse: number;
    label: string;
  } | null>(null);
  const [undo, setUndo] = useState<InsertResult | null>(null);

  useEffect(() => {
    if (useStudyLaunchStore.getState().consumeOpenSearchStudy()) {
      setMode('study');
    }
  }, []);

  const openSearchStudy = useStudyLaunchStore((s) => s.openSearchStudy);
  useEffect(() => {
    if (!openSearchStudy) return;
    if (useStudyLaunchStore.getState().consumeOpenSearchStudy()) {
      setMode('study');
    }
  }, [openSearchStudy]);

  const parsedRef = useMemo(() => parseReference(query), [query]);

  /** Book picks for short prefixes / abbreviations ("jh" → John, 1–3 John). */
  const bookHits = useMemo(() => {
    if (mode !== 'bible') return [];
    if (parsedRef) return [];
    const q = query.trim();
    if (!q || /\d/.test(q)) return [];
    return suggestBooks(q);
  }, [mode, query, parsedRef]);

  useEffect(() => {
    if (mode === 'study') return;
    let cancelled = false;
    const handle = setTimeout(async () => {
      if (!query.trim()) {
        if (!cancelled) {
          setNotes([]);
          setTags([]);
          setVerses([]);
          setRefVerses([]);
          setSearching(false);
          setSearchError(null);
        }
        return;
      }

      if (!cancelled) {
        setSearching(true);
        setSearchError(null);
      }

      try {
      const bible = await getBibleDb();

      if (parsedRef && mode === 'bible') {
        const rows = await getVerses(bible, {
          translation,
          bookId: parsedRef.bookId,
          chapter: parsedRef.chapter,
          verseStart: parsedRef.verseStart,
          verseEnd: parsedRef.verseEnd ?? parsedRef.verseStart,
        });
        if (!cancelled) setRefVerses(rows);
      } else if (!cancelled) {
        setRefVerses([]);
      }

      if (mode === 'notes') {
        const db = await getAppDb();
        const results = await searchAll(db, query);
        if (!cancelled) {
          setNotes(results.notes);
          setTags(results.tags);
          setVerses([]);
        }
        return;
      }

      // Only an explicit reference ("John 3:16") suppresses the text search —
      // that jump is unambiguous and `refVerses` already answers it. A fuzzy
      // book *suggestion* must not: "sit" scores Esther on its consonant
      // skeleton ("st" vs "esth"), and skipping the search on that basis hid
      // every verse containing the word "sit".
      const found = parsedRef
        ? { rows: [] as VerseRow[], mode: 'exact' as const }
        : await searchVersesDetailed(bible, query, translation, 40, { broaden: true });
      if (!cancelled) {
        setNotes([]);
        setTags([]);
        setVerses(found.rows);
        setVerseMode(found.mode);
      }
      } catch (e) {
        if (__DEV__) console.error(e);
        Sentry.captureException(e);
        if (!cancelled) {
          setNotes([]);
          setTags([]);
          setVerses([]);
          setRefVerses([]);
          setSearchError(userFacingError(e, 'Couldn’t run that search.'));
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, translation, parsedRef, mode, retryTick]);

  const empty =
    mode !== 'study' &&
    query.trim().length > 0 &&
    notes.length === 0 &&
    tags.length === 0 &&
    verses.length === 0 &&
    bookHits.length === 0 &&
    !parsedRef;

  const data: Row[] = useMemo(() => {
    if (mode === 'study') return [];
    if (mode === 'notes') {
      return [
        ...(notes.length
          ? [{ kind: 'header' as const, id: 'h-notes', label: 'Notes', count: notes.length }]
          : []),
        ...notes.map((n) => ({ kind: 'note' as const, ...n })),
        ...(tags.length
          ? [{ kind: 'header' as const, id: 'h-tags', label: 'Tags', count: tags.length }]
          : []),
        ...tags.map((t) => ({ kind: 'tag' as const, ...t })),
      ];
    }
    return [
      ...(parsedRef
        ? [
            {
              kind: 'ref' as const,
              id: 'jump-ref',
              label: parsedRef.label,
              bookId: parsedRef.bookId,
              chapter: parsedRef.chapter,
              verseStart: parsedRef.verseStart,
            },
          ]
        : []),
      ...(bookHits.length
        ? [
            { kind: 'header' as const, id: 'h-books', label: 'Books', count: bookHits.length },
            ...bookHits.map((b) => ({
              kind: 'book' as const,
              id: `book-${b.id}`,
              bookId: b.id,
              name: b.name,
              abbreviation: b.abbreviation,
            })),
          ]
        : []),
      ...refVerses.map((v) => ({ kind: 'verse' as const, listId: `ref-${v.id}`, ...v })),
      ...(verses.length
        ? [
            {
              kind: 'header' as const,
              id: 'h-verses',
              label: verseMode === 'broadened' ? 'Partial matches' : 'Scripture',
              count: verses.length,
            },
          ]
        : []),
      // Say it plainly when the words were not all found together. Presenting
      // any-word hits as if they were the answer is what made search look like
      // it was making things up.
      ...(verses.length && verseMode === 'broadened'
        ? [
            {
              kind: 'note-line' as const,
              id: 'verses-broadened',
              text: `No verse contains all of “${query.trim()}”. These contain some of those words.`,
            },
          ]
        : []),
      ...verses.map((v) => ({ kind: 'verse' as const, listId: `v-${v.id}`, ...v })),
    ];
  }, [mode, notes, tags, verses, verseMode, refVerses, parsedRef, bookHits, query]);

  const goToPassage = useCallback(
    (bookId: number, chapter: number, verse?: number) => {
      setPassage(bookId, chapter);
      if (verse != null) {
        useReaderJumpStore.getState().requestJump({ bookId, chapter, verse, select: true });
      }
      router.push('/(tabs)/bible');
    },
    [setPassage, router]
  );

  const sendVerseToNote = useCallback(async (bookId: number, chapter: number, verse: number, label: string) => {
    try {
      const result = await sendVersesToNote([{ bookId, chapter, verse }], label);
      if (result) setUndo(result);
    } catch (e) {
      Sentry.captureException(e);
    }
  }, []);

  const openVerseActions = useCallback((bookId: number, chapter: number, verse: number) => {
    setVerseSheet({
      bookId,
      chapter,
      verse,
      label: formatReference(bookId, chapter, verse),
    });
  }, []);

  // Ink & Ribbon: rows are separated by hairlines, never boxed or tinted, and
  // the accent colour appears only on Scripture references.
  const renderRow = useCallback(
    ({ item }: ListRenderItemInfo<Row>) => {
      if (item.kind === 'header') {
        return (
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionLabel, { color: colors.inkMuted, fontFamily: fonts.uiSemiBold }]}>
              {item.label}
            </Text>
            <Text style={[styles.sectionCount, { color: colors.inkFaint, fontFamily: fonts.mono }]}>
              {item.count}
            </Text>
          </View>
        );
      }
      if (item.kind === 'note-line') {
        return (
          <View style={styles.notice}>
            <Info size={14} color={colors.inkFaint} strokeWidth={2} style={styles.noticeIcon} />
            <Text style={[styles.noticeText, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
              {item.text}
            </Text>
          </View>
        );
      }
      if (item.kind === 'ref') {
        return (
          <Pressable
            onPress={() => goToPassage(item.bookId, item.chapter)}
            accessibilityRole="button"
            accessibilityLabel={`Go to ${item.label}`}
            style={({ pressed }) => [
              styles.inline,
              styles.jump,
              { borderBottomColor: colors.line, opacity: pressed ? 0.6 : 1 },
            ]}>
            <Text style={[styles.flex, styles.jumpLabel, { color: colors.accent, fontFamily: fonts.uiSemiBold }]}>
              {item.label}
            </Text>
            <ArrowRight size={18} color={colors.inkMuted} strokeWidth={2} />
          </Pressable>
        );
      }
      if (item.kind === 'book') {
        return (
          <Pressable
            onPress={() => goToPassage(item.bookId, 1)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
            <View style={styles.icon}>
              <BookOpen size={18} color={colors.inkFaint} strokeWidth={1.9} />
            </View>
            <View style={[styles.rowBody, styles.inline, { borderBottomColor: colors.line }]}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
                  {item.name}
                </Text>
                <Text style={[styles.rowMeta, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
                  {item.abbreviation}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.inkFaint} strokeWidth={2} />
            </View>
          </Pressable>
        );
      }
      if (item.kind === 'tag') {
        return (
          <Pressable
            onPress={() => {
              setFilterTag(item.id);
              router.push('/(tabs)');
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
            <View style={styles.icon}>
              <Hash size={17} color={colors.inkFaint} strokeWidth={2} />
            </View>
            <View style={[styles.rowBody, styles.inline, { borderBottomColor: colors.line }]}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
                  {item.name}
                </Text>
                <Text style={[styles.rowMeta, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
                  {item.count} {item.count === 1 ? 'note' : 'notes'}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.inkFaint} strokeWidth={2} />
            </View>
          </Pressable>
        );
      }
      if (item.kind === 'verse') {
        const label = formatReference(item.book_id, item.chapter, item.verse);
        // A reference lookup matched no words, so there is nothing to emphasise.
        const term = item.listId.startsWith('ref-') ? '' : query;
        return (
          <View style={[styles.verseRow, { borderBottomColor: colors.line }]}>
            <Pressable
              onPress={() => goToPassage(item.book_id, item.chapter, item.verse)}
              onLongPress={() => openVerseActions(item.book_id, item.chapter, item.verse)}
              delayLongPress={280}
              style={({ pressed }) => [styles.flex, { opacity: pressed ? 0.6 : 1 }]}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint="Opens in the Bible reader. Long-press for more actions.">
              <Text style={[styles.verseRef, { color: colors.accent, fontFamily: fonts.uiSemiBold }]}>
                {label}
              </Text>
              <Highlighted
                text={item.text}
                term={term}
                numberOfLines={3}
                style={{
                  marginTop: 4,
                  color: colors.inkMuted,
                  fontFamily: fonts.reading,
                  fontSize: scaled(15),
                  lineHeight: scaled(23),
                }}
                strongStyle={{ color: colors.ink, fontFamily: fonts.readingMedium }}
              />
            </Pressable>
            <Pressable
              onPress={() =>
                void sendVerseToNote(item.book_id, item.chapter, item.verse, label)
              }
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Send ${label} to note`}
              style={({ pressed }) => [styles.sendBtn, { opacity: pressed ? 0.5 : 1 }]}>
              <NotebookPen size={18} color={colors.inkMuted} strokeWidth={1.9} />
            </Pressable>
          </View>
        );
      }
      return (
        <Pressable
          onPress={() => router.push(`/note/${item.id}`)}
          accessibilityRole="button"
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}>
          <View style={[styles.icon, styles.iconTop]}>
            <NotebookPen size={18} color={colors.inkFaint} strokeWidth={1.9} />
          </View>
          <View style={[styles.rowBody, { borderBottomColor: colors.line }]}>
            <Text
              numberOfLines={1}
              style={[styles.rowTitle, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
              {item.title}
            </Text>
            {item.folderName ? (
              <Text style={[styles.rowMeta, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
                {item.folderName}
              </Text>
            ) : null}
            {item.snippet ? (
              // The user's own words, so the UI face — Literata is kept for Scripture.
              <Highlighted
                text={item.snippet}
                term={query}
                numberOfLines={2}
                style={{
                  marginTop: 4,
                  color: colors.inkMuted,
                  fontFamily: fonts.ui,
                  fontSize: scaled(14),
                  lineHeight: scaled(20),
                }}
                strongStyle={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}
              />
            ) : null}
          </View>
        </Pressable>
      );
    },
    [colors, query, goToPassage, openVerseActions, router, sendVerseToNote, setFilterTag]
  );

  const renderBody = () => {
    if (!query.trim()) {
      if (mode === 'notes') return null;
      return (
        <View style={styles.idle}>
          {BIBLE_EXAMPLES.map((example) => {
            const isReference = /\d/.test(example);
            return (
              <Pressable
                key={example}
                onPress={() => setQuery(example)}
                accessibilityRole="button"
                accessibilityLabel={`Search for ${example}`}
                style={({ pressed }) => [
                  styles.exampleRow,
                  { borderBottomColor: colors.line, opacity: pressed ? 0.6 : 1 },
                ]}>
                <Text
                  style={[
                    styles.exampleText,
                    {
                      color: isReference ? colors.accent : colors.ink,
                      fontFamily: fonts.uiMedium,
                    },
                  ]}>
                  {example}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            onPress={() => router.push('/scripture-index')}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.exampleRow,
              styles.inline,
              { borderBottomColor: colors.line, opacity: pressed ? 0.6 : 1 },
            ]}>
            <Library size={18} color={colors.inkMuted} strokeWidth={1.9} />
            <Text style={[styles.flex, styles.exampleText, { color: colors.ink, fontFamily: fonts.uiMedium }]}>
              Scripture Index
            </Text>
            <ChevronRight size={18} color={colors.inkFaint} strokeWidth={2} />
          </Pressable>
        </View>
      );
    }

    if (searchError) {
      return (
        <Pressable onPress={() => setRetryTick((t) => t + 1)}>
          <EmptyState title="Search didn’t finish" body={`${searchError} Tap to try again.`} />
        </Pressable>
      );
    }

    if (searching && data.length === 0) {
      // Shaped like the results that are coming, so nothing jumps when they land.
      return (
        <View style={styles.skeleton}>
          {mode === 'notes' ? <NotesListSkeleton rows={5} /> : <VerseListSkeleton rows={4} />}
        </View>
      );
    }

    if (empty && !searching) {
      return <EmptyState title={`No matches for “${query.trim()}”`} />;
    }

    return (
      <FlashList
        data={data}
        keyExtractor={(item) => (item.kind === 'verse' ? item.listId : item.id)}
        getItemType={(item) => item.kind}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        renderItem={renderRow}
      />
    );
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top']}>
      {/* No page title: the tab bar already names this screen, and the scope
          switch says what is being searched. */}
      <SegmentedControl options={MODES} value={mode} onChange={setMode} style={styles.scope} />

      {mode === 'study' ? (
        <StudyPanel />
      ) : (
        <>
          <SearchField
            value={query}
            onChangeText={setQuery}
            placeholder={mode === 'notes' ? 'Titles, tags, or phrases' : 'Book, reference, or word'}
            autoFocus
            style={styles.field}
          />
          {renderBody()}
        </>
      )}

      <ActionSheet
        visible={verseSheet !== null}
        onClose={() => setVerseSheet(null)}
        title={verseSheet?.label}
        actions={
          verseSheet
            ? ([
                {
                  label: 'Open in reader',
                  onPress: () =>
                    goToPassage(verseSheet.bookId, verseSheet.chapter, verseSheet.verse),
                },
                {
                  label: 'Send to note',
                  onPress: () =>
                    void sendVerseToNote(
                      verseSheet.bookId,
                      verseSheet.chapter,
                      verseSheet.verse,
                      verseSheet.label
                    ),
                },
              ] satisfies ActionSheetItem[])
            : []
        }
      />

      <UndoToast
        visible={undo !== null}
        message={undo ? `Saved to ${undo.noteTitle}` : ''}
        onUndo={() => {
          if (undo) void undoBasketInsert(undo);
          setUndo(null);
        }}
        onDismiss={() => setUndo(null)}
      />
    </SafeAreaView>
  );
}

/** Renders `text` with every word of `term` (two letters or more) emphasised. */
function Highlighted({
  text,
  term,
  style,
  strongStyle,
  numberOfLines,
}: {
  text: string;
  term: string;
  style: StyleProp<TextStyle>;
  strongStyle: StyleProp<TextStyle>;
  numberOfLines?: number;
}) {
  const words = term
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) {
    return (
      <Text style={style} numberOfLines={numberOfLines}>
        {text}
      </Text>
    );
  }
  // A capturing split keeps the matches, at every odd index.
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'ig'));
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <Text key={i} style={strongStyle}>
            {part}
          </Text>
        ) : (
          part
        )
      )}
    </Text>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
  flex: { flex: 1 },
  inline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  scope: {
    marginHorizontal: space[5],
    marginBottom: space[3],
  },
  field: {
    marginHorizontal: space[5],
    marginBottom: space[1],
  },
  list: {
    paddingHorizontal: space[5],
    paddingBottom: space[8],
  },
  skeleton: {
    paddingHorizontal: space[5],
    paddingTop: space[4],
  },
  idle: {
    paddingHorizontal: space[5],
    paddingTop: space[2],
  },
  exampleRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  exampleText: {
    fontSize: 15,
    lineHeight: 21,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: space[5],
    marginBottom: space[1],
  },
  sectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  sectionCount: {
    fontSize: 12,
    lineHeight: 16,
  },
  notice: {
    flexDirection: 'row',
    gap: space[2],
    marginTop: space[1],
    marginBottom: space[2],
  },
  noticeIcon: {
    marginTop: 3,
  },
  noticeText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  jump: {
    marginTop: space[2],
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  jumpLabel: {
    fontSize: 17,
    lineHeight: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
  },
  rowBody: {
    flex: 1,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 21,
  },
  rowMeta: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 1,
  },
  icon: {
    width: 24,
    alignItems: 'center',
  },
  iconTop: {
    alignSelf: 'flex-start',
    marginTop: 14,
  },
  verseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  verseRef: {
    fontSize: 13,
    lineHeight: 18,
  },
  sendBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
