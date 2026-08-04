import { memo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MoreHorizontal, Star } from 'lucide-react-native';
import { useRouter } from 'expo-router';

import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { PromptSheet } from '@/src/components/PromptSheet';
import { useFoldersStore } from '@/src/features/folders/store';
import { useNotesStore } from '@/src/features/notes/store';
import type { NoteListItem as NoteListItemModel } from '@/src/types/models';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space, type } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';
import { userFacingError } from '@/src/utils/userFacingError';

type Props = {
  note: NoteListItemModel;
};

type SheetKind = 'menu' | 'move' | 'rename' | 'delete' | 'error' | null;

function formatDate(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const NoteListItem = memo(function NoteListItem({ note }: Props) {
  const { colors } = useTheme();
  const router = useRouter();
  const { headerIcon } = useLayoutScale();
  const toggleFavorite = useNotesStore((s) => s.toggleFavorite);
  const renameNote = useNotesStore((s) => s.renameNote);
  const duplicateNote = useNotesStore((s) => s.duplicateNote);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const moveNote = useNotesStore((s) => s.moveNote);
  const folders = useFoldersStore((s) => s.folders);

  const [sheet, setSheet] = useState<SheetKind>(null);
  const [errorMessage, setErrorMessage] = useState('');

  const closeSheet = () => setSheet(null);

  const menuActions: ActionSheetItem[] = [
    {
      label: note.favorite ? 'Remove favorite' : 'Favorite',
      onPress: () => void toggleFavorite(note.id, !note.favorite),
    },
    {
      label: 'Rename',
      onPress: () => setSheet('rename'),
    },
    {
      label: 'Move to folder…',
      onPress: () => setSheet('move'),
    },
    {
      label: 'Duplicate',
      onPress: () =>
        void duplicateNote(note.id)
          .then((copy) => {
            if (copy) router.push(`/note/${copy.id}`);
          })
          .catch((e) => {
            setErrorMessage(userFacingError(e, 'Couldn’t duplicate this note.'));
            setSheet('error');
          }),
    },
    {
      label: 'Delete',
      destructive: true,
      onPress: () => setSheet('delete'),
    },
  ];

  const moveActions: ActionSheetItem[] = [
    {
      label: 'No folder',
      muted: true,
      onPress: () => void moveNote(note.id, null),
    },
    ...folders.map((f) => ({
      label: f.name,
      onPress: () => void moveNote(note.id, f.id),
    })),
  ];

  const deleteActions: ActionSheetItem[] = [
    {
      label: 'Delete note',
      destructive: true,
      onPress: () =>
        void deleteNote(note.id).catch((e) => {
          setErrorMessage(userFacingError(e, 'Couldn’t delete this note.'));
          setSheet('error');
        }),
    },
  ];

  return (
    <>
      <Pressable
        onPress={() => router.push(`/note/${note.id}`)}
        onLongPress={() => setSheet('menu')}
        delayLongPress={280}
        style={({ pressed }) => [
          styles.row,
          { borderBottomColor: colors.line, opacity: pressed ? 0.7 : 1 },
        ]}>
        <View style={styles.titleRow}>
          <Text
            style={[styles.title, { color: colors.ink, fontFamily: fonts.uiSemiBold }]}
            numberOfLines={1}>
            {note.title || 'Untitled'}
          </Text>
          <View style={styles.titleActions}>
            {note.favorite ? (
              <Star
                size={Math.round(headerIcon * 0.72)}
                color={colors.ink}
                fill={colors.ink}
                strokeWidth={1.75}
              />
            ) : null}
            <Pressable
              onPress={() => setSheet('menu')}
              hitSlop={12}
              accessibilityLabel="Note actions"
              accessibilityRole="button"
              style={styles.moreBtn}>
              <MoreHorizontal size={headerIcon} color={colors.inkMuted} strokeWidth={1.75} />
            </Pressable>
          </View>
        </View>

        <View style={styles.metaRow}>
          {note.previewRefs.slice(0, 1).map((ref) => (
            <View
              key={ref}
              style={[styles.refChip, { backgroundColor: colors.accentTint }]}>
              <Text style={[styles.refText, { color: colors.accent, fontFamily: fonts.uiMedium }]}>
                {ref}
              </Text>
            </View>
          ))}
          <Text style={[styles.meta, { color: colors.inkFaint, fontFamily: fonts.ui }]}>
            {[note.folderName, formatDate(note.updatedAt)].filter(Boolean).join(' · ')}
          </Text>
        </View>

        {note.tags.length > 0 ? (
          <View style={styles.tags}>
            {note.tags.slice(0, 2).map((tag) => (
              <View
                key={tag.id}
                style={[styles.tagChip, { backgroundColor: colors.surfaceSunken }]}>
                <Text
                  style={[styles.tagText, { color: colors.inkMuted, fontFamily: fonts.uiMedium }]}>
                  #{tag.name}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </Pressable>

      <ActionSheet
        visible={sheet === 'menu'}
        onClose={closeSheet}
        title={note.title || 'Untitled'}
        actions={menuActions}
      />
      <ActionSheet
        visible={sheet === 'move'}
        onClose={closeSheet}
        title="Move to folder"
        actions={moveActions}
      />
      <PromptSheet
        visible={sheet === 'rename'}
        onClose={closeSheet}
        title="Rename note"
        initialValue={note.title === 'Untitled' ? '' : note.title}
        placeholder="Title"
        confirmLabel="Rename"
        onConfirm={(title) => {
          void renameNote(note.id, title).catch((e) => {
            setErrorMessage(userFacingError(e, 'Couldn’t rename this note.'));
            setSheet('error');
          });
        }}
      />
      <ActionSheet
        visible={sheet === 'delete'}
        onClose={closeSheet}
        title="Delete this note?"
        message="It will be removed from your device."
        actions={deleteActions}
      />
      <ActionSheet
        visible={sheet === 'error'}
        onClose={closeSheet}
        title="Something went wrong"
        message={errorMessage}
        actions={[]}
      />
    </>
  );
});

const styles = StyleSheet.create({
  row: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[2],
  },
  title: {
    flex: 1,
    fontSize: 16,
    lineHeight: 22,
  },
  titleActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  moreBtn: {
    padding: 4,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    flexWrap: 'wrap',
  },
  refChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  refText: {
    ...type.label,
  },
  meta: {
    ...type.label,
  },
  tags: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 6,
  },
  tagChip: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.chip - 4,
  },
  tagText: {
    ...type.label,
  },
});
