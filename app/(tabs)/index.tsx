import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { BookOpen, MoreHorizontal } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EmptyState } from '@/src/components/EmptyState';
import { Fab } from '@/src/components/Fab';
import { FolderPills } from '@/src/components/FolderPills';
import { NotesListSkeleton } from '@/src/components/Skeleton';
import { ThemeToggle } from '@/src/components/ThemeToggle';
import { useFoldersStore } from '@/src/features/folders/store';
import { NoteListItem } from '@/src/features/notes/NoteListItem';
import { useNotesStore } from '@/src/features/notes/store';
import { TemplatePicker } from '@/src/features/sermon/TemplatePicker';
import { getTemplate, type SermonTemplateId } from '@/src/features/sermon/templates';
import { useTheme } from '@/src/theme/ThemeProvider';
import { space } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';

export default function NotesHomeScreen() {
  const { colors } = useTheme();
  const { headerIcon } = useLayoutScale();
  // Sized to sit level with the pills; the same ratio the Bible reader uses.
  const actionIcon = Math.round(headerIcon * 0.88);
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
      {/*
        No "Notes" title — the tab bar already names the screen. The folder
        filter takes the top row instead, since choosing what to look at is the
        first thing you do here. Search lives in the tab bar, so it has no
        button of its own.
      */}
      <View style={styles.topBar}>
        <View style={styles.pills}>
          <FolderPills pills={pills} activeId={activePill} onSelect={onSelectPill} />
          {/* Pills scroll beneath the actions; fade them out instead of
              slicing the last one in half against the divider. */}
          <View
            pointerEvents="none"
            style={[
              styles.fade,
              {
                experimental_backgroundImage: `linear-gradient(to right, ${colors.bg}00, ${colors.bg})`,
              },
            ]}
          />
        </View>
        <View style={styles.actions}>
          <View style={[styles.divider, { backgroundColor: colors.line }]} />
          <View style={styles.iconBtn}>
            <ThemeToggle size={actionIcon} />
          </View>
          <Pressable
            onPress={() => router.push('/scripture-index')}
            accessibilityRole="button"
            accessibilityLabel="Scripture Index"
            style={({ pressed }) => [styles.iconBtn, { opacity: pressed ? 0.6 : 1 }]}>
            <BookOpen size={actionIcon} color={colors.inkMuted} strokeWidth={1.75} />
          </Pressable>
          <Pressable
            onPress={() => router.push('/settings')}
            accessibilityRole="button"
            accessibilityLabel="Settings"
            style={({ pressed }) => [styles.iconBtn, { opacity: pressed ? 0.6 : 1 }]}>
            <MoreHorizontal size={actionIcon} color={colors.inkMuted} strokeWidth={1.75} />
          </Pressable>
        </View>
      </View>

      <FlashList
        data={notes}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => <NoteListItem note={item} />}
        ListEmptyComponent={
          loading ? (
            <NotesListSkeleton rows={6} />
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
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: space[2],
  },
  // Explicit grow/shrink, not `flex: 1`: FolderPills sets `flexGrow: 0`, and in
  // Yoga an explicit flexGrow beats the `flex` shorthand whatever the order —
  // which left the pills at zero width.
  pills: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    // With the 40pt button's own inset, the last glyph lands about 20pt from
    // the edge — the same gutter the list and the pills use on the left.
    paddingRight: space[3],
  },
  fade: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: 32,
  },
  divider: {
    width: StyleSheet.hairlineWidth,
    height: 20,
    marginRight: space[1],
  },
  iconBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  list: {
    paddingHorizontal: space[5],
    paddingBottom: 100,
    flexGrow: 1,
  },
});
