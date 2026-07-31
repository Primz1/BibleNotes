import { useCallback, useState } from 'react';
import {
  Pressable,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ChevronLeft } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/EmptyState';
import { InkSpinner } from '@/src/components/InkSpinner';
import { getAppDb } from '@/src/database';
import {
  listReferencesGrouped,
  type ScriptureIndexBook,
  type ScriptureIndexEntry,
} from '@/src/database/app/references';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';
import { userFacingError } from '@/src/utils/userFacingError';

type Section = {
  title: string;
  bookId: number;
  chapter: number;
  data: ScriptureIndexEntry[];
};

function booksToSections(books: ScriptureIndexBook[]): Section[] {
  const sections: Section[] = [];
  for (const book of books) {
    for (const ch of book.chapters) {
      sections.push({
        title: `${book.bookName} ${ch.chapter}`,
        bookId: book.bookId,
        chapter: ch.chapter,
        data: ch.entries,
      });
    }
  }
  return sections;
}

export default function ScriptureIndexScreen() {
  const { colors } = useTheme();
  const { headerIcon } = useLayoutScale();
  const router = useRouter();
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;
      (async () => {
        setLoading(true);
        setError(null);
        try {
          const db = await getAppDb();
          const books = await listReferencesGrouped(db);
          if (!cancelled) setSections(booksToSections(books));
        } catch (e) {
          if (__DEV__) console.error(e);
          if (!cancelled) {
            setError(userFacingError(e, 'Couldn’t load your Scripture index.'));
            setSections([]);
          }
        } finally {
          if (!cancelled) setLoading(false);
        }
      })();
      return () => {
        cancelled = true;
      };
    }, [])
  );

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityLabel="Back"
          style={styles.backBtn}>
          <ChevronLeft size={headerIcon} color={colors.ink} strokeWidth={1.75} />
        </Pressable>
        <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
          Scripture Index
        </Text>
        <View style={{ width: headerIcon + 8 }} />
      </View>

      {loading ? (
        <View style={styles.centered}>
          <InkSpinner size={28} color={colors.inkMuted} />
        </View>
      ) : error ? (
        <EmptyState title="Something went wrong" body={error} />
      ) : sections.length === 0 ? (
        <EmptyState
          title="No passages yet"
          body="Add a scripture block or insert a verse from the Bible — they’ll show up here, grouped by book."
        />
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item, index) =>
            `${item.noteId}-${item.bookId}-${item.chapter}-${item.verseStart}-${index}`
          }
          stickySectionHeadersEnabled
          contentContainerStyle={styles.list}
          renderSectionHeader={({ section }) => (
            <View style={[styles.sectionHeader, { backgroundColor: colors.bg }]}>
              <Text
                style={{
                  color: colors.inkMuted,
                  fontFamily: fonts.uiMedium,
                  fontSize: 13,
                  letterSpacing: 0.3,
                }}>
                {section.title}
              </Text>
            </View>
          )}
          renderItem={({ item }) => (
            <Pressable
              onPress={() => router.push(`/note/${item.noteId}`)}
              style={[styles.row, { borderBottomColor: colors.line }]}>
              <Text
                style={{ color: colors.accent, fontFamily: fonts.uiMedium, fontSize: 13 }}
                numberOfLines={1}>
                {item.label}
              </Text>
              <Text
                style={{
                  color: colors.ink,
                  fontFamily: fonts.ui,
                  fontSize: 15,
                  marginTop: 2,
                }}
                numberOfLines={1}>
                {item.noteTitle}
              </Text>
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[3],
    paddingBottom: space[3],
  },
  backBtn: { padding: 4 },
  title: {
    fontSize: 18,
  },
  list: {
    paddingBottom: space[8],
  },
  sectionHeader: {
    paddingHorizontal: space[5],
    paddingTop: space[4],
    paddingBottom: space[2],
  },
  row: {
    paddingHorizontal: space[5],
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
