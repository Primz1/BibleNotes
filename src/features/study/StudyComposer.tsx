import { useEffect, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { ChevronDown, ChevronUp, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBasketStore } from '@/src/features/study/basketStore';
import {
  insertBasketIntoNote,
  type GrainMode,
  type InsertResult,
} from '@/src/features/study/insertBasket';
import { useNoteUiStore } from '@/src/features/notes/noteUiStore';
import { useNotesStore } from '@/src/features/notes/store';
import { useFoldersStore } from '@/src/features/folders/store';
import type { Block, EditorDocument } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';
import { formatReference } from '@/src/utils/bookNames';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** When composing from the open note editor. */
  liveDocument?: EditorDocument | null;
  onLiveAppend?: (blocks: Block[]) => void;
  onInserted?: (result: InsertResult) => void;
};

type DestMode = 'active' | 'pick' | 'new';

export function StudyComposer({
  visible,
  onClose,
  liveDocument,
  onLiveAppend,
  onInserted,
}: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const items = useBasketStore((s) => s.items);
  const removeItem = useBasketStore((s) => s.removeItem);
  const moveItem = useBasketStore((s) => s.moveItem);
  const currentNoteId = useNoteUiStore((s) => s.currentNoteId);
  const notes = useNotesStore((s) => s.notes);
  const folders = useFoldersStore((s) => s.folders);
  const loadNotes = useNotesStore((s) => s.loadNotes);
  const loadFolders = useFoldersStore((s) => s.loadFolders);

  const [destMode, setDestMode] = useState<DestMode>('active');
  const [pickedNoteId, setPickedNoteId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [folderId, setFolderId] = useState<string | null>(null);
  const [commentary, setCommentary] = useState('');
  const [grain, setGrain] = useState<GrainMode>('verses');
  const [busy, setBusy] = useState(false);

  const activeNote = notes.find((n) => n.id === currentNoteId);
  const destLabel =
    destMode === 'new'
      ? newTitle.trim() || 'New note'
      : destMode === 'pick'
        ? notes.find((n) => n.id === pickedNoteId)?.title || 'Pick a note'
        : activeNote?.title || (currentNoteId ? 'Active note' : 'No active note');

  useEffect(() => {
    if (!visible) return;
    setDestMode(currentNoteId ? 'active' : 'new');
    setPickedNoteId(currentNoteId);
    setCommentary('');
    setGrain('verses');
    setNewTitle('');
    void loadNotes();
    void loadFolders();
  }, [visible, currentNoteId, loadNotes, loadFolders]);

  const canInsert =
    items.length > 0 &&
    ((destMode === 'active' && !!currentNoteId) ||
      (destMode === 'pick' && !!pickedNoteId) ||
      destMode === 'new');

  const insert = async () => {
    if (!canInsert || busy) return;
    setBusy(true);
    try {
      const result = await insertBasketIntoNote({
        noteId: destMode === 'pick' ? pickedNoteId : destMode === 'active' ? currentNoteId : null,
        createNew:
          destMode === 'new'
            ? { title: newTitle.trim() || 'Study notes', folderId }
            : undefined,
        commentary,
        grain,
        liveDocument,
        onLiveAppend,
      });
      if (result) {
        onClose();
        onInserted?.(result);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={[
            styles.scrim,
            { backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : 'rgba(26,22,19,0.28)' },
          ]}
          onPress={onClose}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.surface,
              borderColor: colors.line,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}>
          <View style={[styles.handle, { backgroundColor: colors.line }]} />
          <View style={styles.headerRow}>
            <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 17 }}>
              Add to note
            </Text>
            <Pressable onPress={onClose} hitSlop={8} accessibilityLabel="Close">
              <X size={20} color={colors.inkMuted} />
            </Pressable>
          </View>

          <ScrollView
            keyboardShouldPersistTaps="handled"
            style={{ maxHeight: 460 }}
            contentContainerStyle={{ paddingBottom: space[4] }}>
            <Text style={[styles.label, { color: colors.inkMuted }]}>Destination</Text>
            <View style={styles.row}>
              {(
                [
                  ['active', 'Active'],
                  ['pick', 'Pick'],
                  ['new', 'New…'],
                ] as const
              ).map(([id, label]) => {
                const on = destMode === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setDestMode(id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: on ? colors.surfaceSunken : colors.bg,
                        borderColor: colors.line,
                      },
                    ]}>
                    <Text
                      style={{
                        color: on ? colors.ink : colors.inkMuted,
                        fontFamily: fonts.uiMedium,
                        fontSize: 13,
                      }}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 6 }}>
              {destLabel}
            </Text>

            {destMode === 'pick' ? (
              <View style={{ marginTop: space[3], gap: 4 }}>
                {notes.slice(0, 40).map((n) => {
                  const on = pickedNoteId === n.id;
                  return (
                    <Pressable
                      key={n.id}
                      onPress={() => setPickedNoteId(n.id)}
                      style={[
                        styles.pickRow,
                        { borderColor: colors.line, backgroundColor: on ? colors.surfaceSunken : 'transparent' },
                      ]}>
                      <Text
                        numberOfLines={1}
                        style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>
                        {n.title || 'Untitled'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {destMode === 'new' ? (
              <View style={{ marginTop: space[3], gap: space[2] }}>
                <TextInput
                  value={newTitle}
                  onChangeText={setNewTitle}
                  placeholder="Note title"
                  placeholderTextColor={colors.inkFaint}
                  style={[
                    styles.input,
                    {
                      color: colors.ink,
                      borderColor: colors.line,
                      backgroundColor: colors.bg,
                      fontFamily: fonts.ui,
                    },
                  ]}
                />
                {folders.length ? (
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={styles.row}>
                      <Pressable
                        onPress={() => setFolderId(null)}
                        style={[
                          styles.chip,
                          {
                            borderColor: colors.line,
                            backgroundColor: folderId == null ? colors.surfaceSunken : colors.bg,
                          },
                        ]}>
                        <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12 }}>
                          No folder
                        </Text>
                      </Pressable>
                      {folders.map((f) => (
                        <Pressable
                          key={f.id}
                          onPress={() => setFolderId(f.id)}
                          style={[
                            styles.chip,
                            {
                              borderColor: colors.line,
                              backgroundColor: folderId === f.id ? colors.surfaceSunken : colors.bg,
                            },
                          ]}>
                          <Text style={{ color: colors.inkMuted, fontFamily: fonts.ui, fontSize: 12 }}>
                            {f.name}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                ) : null}
              </View>
            ) : null}

            <Text style={[styles.label, { color: colors.inkMuted, marginTop: space[4] }]}>
              Commentary (optional)
            </Text>
            <TextInput
              value={commentary}
              onChangeText={setCommentary}
              placeholder="A thought above the verses…"
              placeholderTextColor={colors.inkFaint}
              multiline
              style={[
                styles.input,
                {
                  minHeight: 72,
                  textAlignVertical: 'top',
                  color: colors.ink,
                  borderColor: colors.line,
                  backgroundColor: colors.bg,
                  fontFamily: fonts.reading,
                },
              ]}
            />

            <Text style={[styles.label, { color: colors.inkMuted, marginTop: space[4] }]}>Grain</Text>
            <View style={styles.row}>
              {(
                [
                  ['verses', 'Verses only'],
                  ['finding', 'Verse + finding'],
                ] as const
              ).map(([id, label]) => {
                const on = grain === id;
                return (
                  <Pressable
                    key={id}
                    onPress={() => setGrain(id)}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: on ? colors.surfaceSunken : colors.bg,
                        borderColor: colors.line,
                      },
                    ]}>
                    <Text
                      style={{
                        color: on ? colors.ink : colors.inkMuted,
                        fontFamily: fonts.uiMedium,
                        fontSize: 13,
                      }}>
                      {label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={[styles.label, { color: colors.inkMuted, marginTop: space[4] }]}>
              Items · {items.length}
            </Text>
            {items.map((item, index) => (
              <View
                key={item.id}
                style={[styles.itemRow, { borderBottomColor: colors.line }]}>
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium }}>
                    {formatReference(item.ref.bookId, item.ref.chapter, item.ref.verse)}
                  </Text>
                  {item.source?.strongsNumber ? (
                    <Text style={{ color: colors.inkFaint, fontFamily: fonts.mono, fontSize: 11 }}>
                      {[item.source.lemma, item.source.strongsNumber].filter(Boolean).join(' · ')}
                    </Text>
                  ) : null}
                </View>
                <View style={styles.itemActions}>
                  <Pressable
                    onPress={() => moveItem(index, Math.max(0, index - 1))}
                    hitSlop={6}
                    disabled={index === 0}>
                    <ChevronUp size={18} color={index === 0 ? colors.line : colors.inkMuted} />
                  </Pressable>
                  <Pressable
                    onPress={() => moveItem(index, Math.min(items.length - 1, index + 1))}
                    hitSlop={6}
                    disabled={index === items.length - 1}>
                    <ChevronDown
                      size={18}
                      color={index === items.length - 1 ? colors.line : colors.inkMuted}
                    />
                  </Pressable>
                  <Pressable onPress={() => removeItem(item.id)} hitSlop={6}>
                    <X size={16} color={colors.inkMuted} />
                  </Pressable>
                </View>
              </View>
            ))}
          </ScrollView>

          <Pressable
            onPress={() => void insert()}
            disabled={!canInsert || busy}
            style={[
              styles.insertBtn,
              {
                backgroundColor: canInsert ? colors.ink : colors.line,
                opacity: busy ? 0.7 : 1,
              },
            ]}>
            <Text style={{ color: colors.bg, fontFamily: fonts.uiSemiBold }}>
              {busy ? 'Adding…' : `Insert ${items.length}`}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFill },
  sheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[5],
    paddingTop: 10,
    maxHeight: '92%',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: space[3],
  },
  label: {
    fontFamily: fonts.uiMedium,
    fontSize: 12,
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  input: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.input,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  pickRow: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  itemActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  insertBtn: {
    marginTop: space[3],
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: radius.button,
  },
});
