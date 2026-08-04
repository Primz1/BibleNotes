import { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { BookOpen, MoreHorizontal, Search } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/EmptyState';
import { Fab } from '@/src/components/Fab';
import { FolderPills } from '@/src/components/FolderPills';
import { InkSpinner } from '@/src/components/InkSpinner';
import { ThemeToggle } from '@/src/components/ThemeToggle';
import { useFoldersStore } from '@/src/features/folders/store';
import { NoteListItem } from '@/src/features/notes/NoteListItem';
import { useNotesStore } from '@/src/features/notes/store';
import { TemplatePicker } from '@/src/features/sermon/TemplatePicker';
import { getTemplate, type SermonTemplateId } from '@/src/features/sermon/templates';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';

export default function NotesHomeScreen() {
  const { colors } = useTheme();
  const { headerIcon } = useLayoutScale();
  const router = useRouter();
  const notes = useNotesStore((s) => s.notes);
  const loading = useNotesStore((s) => s.loading);
  const error = useNotesStore((s) => s.error);
  const filterFolderId = useNotesStore((s) => s.filterFolderId);
  const favoritesOnly = useNotesStore((s) => s.favoritesOnly);
  const loadNotes = useNotesStore((s) => s.loadNotes);
  const setFilterFolder = useNotesStore((s) => s.setFilterFolder);
  const setFavoritesOnly = useNotesStore((s) => s.setFavoritesOnly);
  const createNote = useNotesStore((s) => s.createNote);
  const folders = useFoldersStore((s) => s.folders);
  const loadFolders = useFoldersStore((s) => s.loadFolders);
  const [templateOpen, setTemplateOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void loadFolders();
      void loadNotes();
    }, [loadFolders, loadNotes])
  );

  const pills = useMemo(
    () => [
      { id: 'all', label: 'All' },
      { id: 'favorites', label: 'Favorites' },
      ...folders.map((f) => ({ id: f.id, label: f.name })),
    ],
    [folders]
  );

  const activePill = favoritesOnly ? 'favorites' : filterFolderId ?? 'all';

  const onSelectPill = (id: string) => {
    if (id === 'all') {
      setFilterFolder(null);
      return;
    }
    if (id === 'favorites') {
      setFavoritesOnly(true);
      return;
    }
    setFilterFolder(id);
  };

  const onNewNote = async (templateId?: SermonTemplateId) => {
    const tpl = templateId ? getTemplate(templateId) : undefined;
    const note = await createNote({
      folderId: filterFolderId,
      content: tpl?.build(),
      template:
        templateId === 'sunday-morning' || templateId === 'bible-study' || templateId === 'prayer'
          ? templateId === 'sunday-morning'
            ? 'sermon'
            : templateId === 'prayer'
              ? 'prayer'
              : 'study'
          : null,
    });
    router.push(`/note/${note.id}`);
  };

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.bg }]} edges={['top']}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}>
          Notes
        </Text>
        <View style={styles.headerActions}>
          <ThemeToggle size={headerIcon} />
          <Pressable
            onPress={() => router.push('/scripture-index')}
            hitSlop={12}
            accessibilityLabel="Scripture Index">
            <BookOpen size={headerIcon} color={colors.inkMuted} strokeWidth={1.75} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/(tabs)/search')}
            hitSlop={12}
            accessibilityLabel="Search">
            <Search size={headerIcon} color={colors.inkMuted} strokeWidth={1.75} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/settings')}
            hitSlop={12}
            accessibilityLabel="Settings">
            <MoreHorizontal size={headerIcon} color={colors.inkMuted} strokeWidth={1.75} />
          </Pressable>
        </View>
      </View>

      <FolderPills pills={pills} activeId={activePill} onSelect={onSelectPill} />

      <FlashList
        data={notes}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <NoteListItem note={item} />}
        ListEmptyComponent={
          loading ? (
            <View style={styles.loading}>
              <InkSpinner size={28} color={colors.inkMuted} />
            </View>
          ) : error ? (
            <Pressable onPress={() => void loadNotes()}>
              <EmptyState title="Something went wrong" body={`${error} Tap to try again.`} />
            </Pressable>
          ) : (
            <EmptyState
              title="No notes yet — tap ＋ to start your first"
              body="Notes stay on this device and work offline."
            />
          )
        }
      />

      <Fab onPress={() => void onNewNote()} onLongPress={() => setTemplateOpen(true)} />

      <TemplatePicker
        visible={templateOpen}
        onClose={() => setTemplateOpen(false)}
        onSelect={(id) => void onNewNote(id)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingBottom: space[3],
  },
  title: {
    ...type.screenTitle,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  list: {
    paddingHorizontal: space[5],
    paddingBottom: 100,
    flexGrow: 1,
  },
  loading: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
  },
});
