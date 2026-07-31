import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Search as SearchIcon, X } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getAppDb } from '@/src/database';
import { searchAll, type NoteSearchHit, type TagSearchHit } from '@/src/database/app/search';
import { getBibleDb } from '@/src/database/bible';
import { getVerses, searchVerses, type VerseRow } from '@/src/database/bible/queries';
import { useBibleStore } from '@/src/features/bible/store';
import { useNotesStore } from '@/src/features/notes/store';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';
import { formatReference } from '@/src/utils/bookNames';
import { parseReference } from '@/src/utils/parseReference';
import { scaled } from '@/src/utils/scale';

type Row =
  | { kind: 'header'; id: string; label: string }
  | { kind: 'ref'; id: string; label: string; bookId: number; chapter: number; verseStart: number }
  | ({ kind: 'note' } & NoteSearchHit)
  | ({ kind: 'verse'; listId: string } & VerseRow)
  | ({ kind: 'tag' } & TagSearchHit);

export default function SearchScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const setFilterTag = useNotesStore((s) => s.setFilterTag);
  const setPassage = useBibleStore((s) => s.setPassage);
  const translation = useBibleStore((s) => s.translation);
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<NoteSearchHit[]>([]);
  const [tags, setTags] = useState<TagSearchHit[]>([]);
  const [verses, setVerses] = useState<VerseRow[]>([]);
  const [refVerses, setRefVerses] = useState<VerseRow[]>([]);

  const parsedRef = useMemo(() => parseReference(query), [query]);

  useEffect(() => {
    let cancelled = false;
    const handle = setTimeout(async () => {
      if (!query.trim()) {
        if (!cancelled) {
          setNotes([]);
          setTags([]);
          setVerses([]);
          setRefVerses([]);
        }
        return;
      }

      const bible = await getBibleDb();

      // Jump-to-reference path for rushed "jn 3:16" / "ps23" typing.
      if (parsedRef) {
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

      const db = await getAppDb();
      const results = await searchAll(db, query);
      // Skip noisy text search when the query is clearly a reference.
      const verseHits = parsedRef
        ? []
        : await searchVerses(bible, query, translation, 20);
      if (!cancelled) {
        setNotes(results.notes);
        setTags(results.tags);
        setVerses(verseHits);
      }
    }, 90);
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [query, translation, parsedRef]);

  const empty =
    query.trim().length > 0 &&
    notes.length === 0 &&
    tags.length === 0 &&
    verses.length === 0 &&
    !parsedRef;

  const data: Row[] = [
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
    ...refVerses.map((v) => ({ kind: 'verse' as const, listId: `ref-${v.id}`, ...v })),
    ...(notes.length ? [{ kind: 'header' as const, id: 'h-notes', label: 'NOTES' }] : []),
    ...notes.map((n) => ({ kind: 'note' as const, ...n })),
    ...(verses.length ? [{ kind: 'header' as const, id: 'h-verses', label: 'SCRIPTURE' }] : []),
    ...verses.map((v) => ({ kind: 'verse' as const, listId: `v-${v.id}`, ...v })),
    ...(tags.length ? [{ kind: 'header' as const, id: 'h-tags', label: 'TAGS' }] : []),
    ...tags.map((t) => ({ kind: 'tag' as const, ...t })),
  ];

  const goToPassage = (bookId: number, chapter: number) => {
    setPassage(bookId, chapter);
    router.push('/(tabs)/bible');
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top']}>
      <View
        style={[
          styles.field,
          { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
        ]}>
        <SearchIcon size={scaled(18)} color={colors.inkMuted} strokeWidth={1.75} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="John 3:16, a word, a tag…"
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
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 15, lineHeight: 22 }}>
            Type a reference (jn 3:16), a word from Scripture, a note title, or a tag.
          </Text>
          <Pressable
            onPress={() => router.push('/scripture-index')}
            hitSlop={8}
            style={{ marginTop: space[3] }}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 14 }}>
              Browse Scripture Index
            </Text>
          </Pressable>
        </View>
      ) : null}

      {empty ? (
        <Text style={[styles.idle, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
          Nothing matched &apos;{query.trim()}&apos; — try fewer letters or a book abbr.
        </Text>
      ) : null}

      <FlatList
        data={data}
        keyExtractor={(item) =>
          item.kind === 'verse' ? item.listId : item.id
        }
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => {
          if (item.kind === 'header') {
            return (
              <Text style={[styles.group, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
                {item.label}
              </Text>
            );
          }
          if (item.kind === 'ref') {
            return (
              <Pressable
                onPress={() => goToPassage(item.bookId, item.chapter)}
                style={[
                  styles.jump,
                  { backgroundColor: colors.accentTint, borderColor: colors.line },
                ]}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiSemiBold }}>
                  Go to {item.label}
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
            return (
              <Pressable
                onPress={() => goToPassage(item.book_id, item.chapter)}
                style={[styles.row, { borderBottomColor: colors.line }]}>
                <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>
                  {formatReference(item.book_id, item.chapter, item.verse)}
                </Text>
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
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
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
  jump: {
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: space[2],
  },
  row: {
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
});
