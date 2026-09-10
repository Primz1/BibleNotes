import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { NotebookPen, Search as SearchIcon, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';

import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { EmptyState } from '@/src/components/EmptyState';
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
import { fonts, radius, space, type } from '@/src/theme/tokens';
import { formatReference, suggestBooks } from '@/src/utils/bookNames';
import { parseReference } from '@/src/utils/parseReference';
import { scaled } from '@/src/utils/scale';

type SearchMode = 'notes' | 'bible' | 'study';

type Row =
  | { kind: 'header'; id: string; label: string }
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
        ...(notes.length ? [{ kind: 'header' as const, id: 'h-notes', label: 'NOTES' }] : []),
        ...notes.map((n) => ({ kind: 'note' as const, ...n })),
        ...(tags.length ? [{ kind: 'header' as const, id: 'h-tags', label: 'TAGS' }] : []),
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
            { kind: 'header' as const, id: 'h-books', label: 'BOOKS' },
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
              label: verseMode === 'broadened' ? 'SCRIPTURE — PARTIAL MATCHES' : 'SCRIPTURE',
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

  const renderRow = useCallback(
    ({ item }: ListRenderItemInfo<Row>) => {
      if (item.kind === 'header') {
        return (
          <Text style={[styles.group, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
            {item.label}
          </Text>
        );
      }
      if (item.kind === 'note-line') {
        return (
          <Text style={[styles.noteLine, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
            {item.text}
          </Text>
        );
      }
      if (item.kind === 'ref') {
        return (
          <Pressable
            onPress={() => goToPassage(item.bookId, item.chapter)}
            style={({ pressed }) => [
              styles.jump,
              { borderBottomColor: colors.line, opacity: pressed ? 0.55 : 1 },
            ]}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiSemiBold }}>
              Go to {item.label}
            </Text>
          </Pressable>
        );
      }
      if (item.kind === 'book') {
        return (
          <Pressable
            onPress={() => goToPassage(item.bookId, 1)}
            style={[styles.row, { borderBottomColor: colors.line }]}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>{item.name}</Text>
            <Text style={{ marginTop: 2, color: colors.inkFaint, fontFamily: fonts.ui }}>
              {item.abbreviation}
            </Text>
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
            style={styles.row}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>
              #{item.name}{' '}
              <Text style={{ color: colors.inkFaint }}>({item.count})</Text>
            </Text>
          </Pressable>
        );
      }
      if (item.kind === 'verse') {
        const label = formatReference(item.book_id, item.chapter, item.verse);
        return (
          <View style={[styles.verseRow, { borderBottomColor: colors.line }]}>
            <Pressable
              onPress={() => goToPassage(item.book_id, item.chapter, item.verse)}
              onLongPress={() => openVerseActions(item.book_id, item.chapter, item.verse)}
              delayLongPress={280}
              style={styles.verseBody}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityHint="Opens in the Bible reader. Long-press for more actions.">
              <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>{label}</Text>
              <Text
                numberOfLines={2}
                style={{
                  marginTop: 4,
                  color: colors.inkMuted,
                  fontFamily: fonts.reading,
                  fontSize: scaled(15),
                  lineHeight: scaled(22),
                }}>
                {item.text}
              </Text>
            </Pressable>
            <Pressable
              onPress={() =>
                void sendVerseToNote(item.book_id, item.chapter, item.verse, label)
              }
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Send ${label} to note`}
              style={({ pressed }) => [
                styles.sendBtn,
                {
                  backgroundColor: colors.accentTint,
                  opacity: pressed ? 0.6 : 1,
                },
              ]}>
              <NotebookPen size={16} color={colors.accent} strokeWidth={2} />
            </Pressable>
          </View>
        );
      }
      return (
        <Pressable
          onPress={() => router.push(`/note/${item.id}`)}
          style={[styles.row, { borderBottomColor: colors.line }]}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold }}>
            {item.title}
            {item.folderName ? (
              <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui }}>
                {'  · '}
                {item.folderName}
              </Text>
            ) : null}
          </Text>
          {item.snippet ? (
            <Text
              numberOfLines={2}
              style={{
                marginTop: 4,
                color: colors.inkMuted,
                fontFamily: fonts.reading,
                fontSize: scaled(15),
                lineHeight: scaled(22),
              }}>
              {item.snippet}
            </Text>
          ) : null}
        </Pressable>
      );
    },
    [colors, goToPassage, openVerseActions, router, sendVerseToNote, setFilterTag]
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top']}>
      <View
        style={[styles.modeRow, { borderBottomColor: colors.line }]}
        accessibilityRole="tablist">
        {MODES.map((m) => {
          const active = mode === m.id;
          return (
            <Pressable
              key={m.id}
              onPress={() => setMode(m.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              style={styles.modeTab}>
              <Text
                style={{
                  color: active ? colors.ink : colors.inkMuted,
                  fontFamily: active ? fonts.uiSemiBold : fonts.uiMedium,
                  fontSize: 15,
                }}>
                {m.label}
              </Text>
              {/* The indicator is the only mark of state — no pill, no fill. */}
              <View
                style={[
                  styles.modeUnderline,
                  { backgroundColor: active ? colors.accent : 'transparent' },
                ]}
              />
            </Pressable>
          );
        })}
      </View>

      {mode === 'study' ? (
        <StudyPanel />
      ) : (
        <>
          <View style={[styles.field, { borderColor: colors.line }]}>
            <SearchIcon size={scaled(18)} color={colors.inkMuted} strokeWidth={1.75} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder={
                mode === 'notes'
                  ? 'Note title, tag, or phrase…'
                  : 'jh, John 3:16, or a word…'
              }
              placeholderTextColor={colors.inkFaint}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
              style={[styles.input, { color: colors.ink, fontFamily: fonts.ui }]}
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8}>
                <X size={scaled(18)} color={colors.inkMuted} strokeWidth={1.75} />
              </Pressable>
            ) : null}
          </View>

          {!query.trim() ? (
            <View style={styles.idleBlock}>
              <Text
                style={{
                  color: colors.inkFaint,
                  fontFamily: fonts.ui,
                  fontSize: 15,
                  lineHeight: 22,
                }}>
                {mode === 'notes'
                  ? 'Search your notes and tags.'
                  : 'Type a book (jh), a reference (jn 3:16), or a word from Scripture.'}
              </Text>
              {mode === 'bible' ? (
                <Pressable
                  onPress={() => router.push('/scripture-index')}
                  hitSlop={8}
                  style={{ marginTop: space[3] }}>
                  <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 14 }}>
                    Browse Scripture Index
                  </Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {empty && !searching && !searchError ? (
            <Text style={[styles.idle, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
              Nothing matched &apos;{query.trim()}&apos; — try fewer letters or a book abbr.
            </Text>
          ) : null}

          {searchError ? (
            <Pressable onPress={() => setRetryTick((t) => t + 1)}>
              <EmptyState
                title="Search didn’t finish"
                body={`${searchError} Tap to try again.`}
              />
            </Pressable>
          ) : searching && data.length === 0 ? (
            // Shaped like the results that are coming, so nothing jumps when they land.
            <View style={styles.list}>
              {mode === 'notes' ? <NotesListSkeleton rows={5} /> : <VerseListSkeleton rows={4} />}
            </View>
          ) : (
            <FlashList
              data={data}
              keyExtractor={(item) => (item.kind === 'verse' ? item.listId : item.id)}
              getItemType={(item) => item.kind}
              contentContainerStyle={styles.list}
              keyboardShouldPersistTaps="handled"
              renderItem={renderRow}
            />
          )}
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

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
  // A real header: full width, tabs sharing it evenly, one hairline beneath.
  modeRow: {
    flexDirection: 'row',
    paddingHorizontal: space[5],
    marginBottom: space[4],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  modeTab: {
    flex: 1,
    alignItems: 'center',
    paddingTop: space[2],
    gap: space[2],
  },
  modeUnderline: {
    height: 2,
    alignSelf: 'stretch',
    marginHorizontal: space[3],
  },
  field: {
    marginHorizontal: space[5],
    marginBottom: space[3],
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[3],
    paddingVertical: space[3],
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
  },
  input: {
    flex: 1,
    ...type.uiBody,
    padding: 0,
  },
  idle: {
    ...type.uiBody,
    paddingHorizontal: space[5],
    marginTop: space[4],
  },
  idleBlock: {
    paddingHorizontal: space[5],
    marginTop: space[4],
  },
  list: {
    paddingHorizontal: space[5],
    paddingBottom: space[8],
  },
  group: {
    ...type.label,
    marginTop: space[4],
    marginBottom: space[2],
  },
  noteLine: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: space[3],
  },
  jump: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginBottom: space[2],
  },
  row: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  verseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  verseBody: {
    flex: 1,
    paddingVertical: 12,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.button,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
