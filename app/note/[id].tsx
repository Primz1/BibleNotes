import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Check, ChevronLeft, MoreHorizontal, Star } from 'lucide-react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sentry from '@sentry/react-native';

import { ThemeToggle } from '@/src/components/ThemeToggle';
import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { InkSpinner } from '@/src/components/InkSpinner';
import { getAppDb } from '@/src/database';
import { getBacklinks, syncLinksFromLabels } from '@/src/database/app/links';
import { useFoldersStore } from '@/src/features/folders/store';
import { BlockEditor } from '@/src/features/notes/BlockEditor';
import { BlockToolbar, type BlockInsertType } from '@/src/features/notes/BlockToolbar';
import { NoteBottomSplit } from '@/src/features/notes/NoteBottomSplit';
import {
  canInsertBlockType,
  DEFAULT_SCRIPTURE_LABEL,
} from '@/src/features/notes/blockInsertGuard';
import { hydrateNoteUi, useNoteUiStore } from '@/src/features/notes/noteUiStore';
import { useNotesStore } from '@/src/features/notes/store';
import { TemplatePicker } from '@/src/features/sermon/TemplatePicker';
import { getTemplate, type SermonTemplateId } from '@/src/features/sermon/templates';
import { documentToHtml, documentToMarkdown } from '@/src/services/export';
import type { Block, EditorDocument } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';
import { useLayoutScale } from '@/src/utils/scale';
import { userFacingError } from '@/src/utils/userFacingError';

function createBlock(kind: BlockInsertType): Block {
  const id = createBlockId();
  switch (kind) {
    case 'heading':
      return { id, type: 'heading', level: 2, text: '' };
    case 'bullet':
      return { id, type: 'bullet', text: '' };
    case 'checklist':
      return { id, type: 'checklist', text: '', checked: false };
    case 'quote':
      return { id, type: 'quote', text: '' };
    case 'scripture':
      return { id, type: 'scripture', refId: id, label: DEFAULT_SCRIPTURE_LABEL };
    case 'noteLink':
      return { id, type: 'noteLink', targetId: '', label: '' };
  }
}

function collectLinkLabels(blocks: Block[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (b.type === 'noteLink' && b.label) out.push(b.label);
    if (b.type === 'section') out.push(...collectLinkLabels(b.children));
  }
  return out;
}

function blockHasText(block: Block): boolean {
  switch (block.type) {
    case 'heading':
    case 'paragraph':
    case 'bullet':
    case 'checklist':
    case 'quote':
      return block.text.trim().length > 0;
    case 'scripture':
      return (block.label ?? '').trim().length > 0;
    case 'noteLink':
      return block.label.trim().length > 0;
    case 'section':
      return (
        block.title.trim().length > 0 || block.children.some(blockHasText)
      );
    default:
      return false;
  }
}

function noteHasBodyContent(doc: EditorDocument): boolean {
  return doc.blocks.some(blockHasText);
}

export default function NoteEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const { headerIcon } = useLayoutScale();
  const router = useRouter();

  const openNote = useNotesStore((s) => s.openNote);
  const saveActiveNote = useNotesStore((s) => s.saveActiveNote);
  const deleteNote = useNotesStore((s) => s.deleteNote);
  const duplicateNote = useNotesStore((s) => s.duplicateNote);
  const toggleFavorite = useNotesStore((s) => s.toggleFavorite);
  const moveNote = useNotesStore((s) => s.moveNote);
  const clearActiveNote = useNotesStore((s) => s.clearActiveNote);
  const activeNote = useNotesStore((s) => s.activeNote);
  const saving = useNotesStore((s) => s.saving);
  const saved = useNotesStore((s) => s.saved);
  const folders = useFoldersStore((s) => s.folders);

  const [title, setTitle] = useState('');
  const [document, setDocument] = useState<EditorDocument | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const [templateOpen, setTemplateOpen] = useState(false);
  const [sheet, setSheet] = useState<'menu' | 'move' | 'delete' | 'notice' | 'bottom' | null>(
    null
  );
  const [notice, setNotice] = useState({ title: '', message: '' });
  const [backlinks, setBacklinks] = useState<{ id: string; title: string }[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [splitAreaHeight, setSplitAreaHeight] = useState(0);
  const [keyboardPad, setKeyboardPad] = useState(0);
  const [padEngaged, setPadEngaged] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedId = useRef<string | null>(null);
  const bottomPaneMode = useNoteUiStore((s) => s.bottomPaneMode);
  const setBottomPaneMode = useNoteUiStore((s) => s.setBottomPaneMode);
  const setCurrentNoteId = useNoteUiStore((s) => s.setCurrentNoteId);

  useEffect(() => {
    void hydrateNoteUi();
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvent, (e) => {
      // Android resize already shrinks the window; still need scroll room so the
      // last lines can move above the keyboard. iOS gets a lighter pad (KAV + insets).
      setKeyboardPad(
        Platform.OS === 'android' ? e.endCoordinates.height : Math.max(space[8], 48)
      );
    });
    const onHide = Keyboard.addListener(hideEvent, () => setKeyboardPad(0));
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!id) return;
      setLoadError(null);
      try {
        const note = await openNote(id);
        if (cancelled) return;
        if (!note) {
          setLoadError('This note couldn’t be found.');
          return;
        }
        setTitle(note.title);
        setDocument(note.content);
        setPadEngaged(false);
        setTagDraft((note.tags ?? []).map((t) => t.name).join(', '));
        loadedId.current = note.id;
        setCurrentNoteId(note.id);
        const db = await getAppDb();
        setBacklinks(await getBacklinks(db, note.id));
      } catch (e) {
        if (__DEV__) console.error(e);
        Sentry.captureException(e);
        if (!cancelled) {
          setLoadError(userFacingError(e, 'Couldn’t open this note.'));
        }
      }
    })();
    return () => {
      cancelled = true;
      clearActiveNote();
      // Keep currentNoteId — study capture destination survives leaving the editor.
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
  }, [id, openNote, clearActiveNote, setCurrentNoteId]);

  const persist = useCallback(
    async (next: { title?: string; content?: EditorDocument; tagNames?: string[] }) => {
      await saveActiveNote({
        title: next.title,
        content: next.content,
        tagNames: next.tagNames,
      });
      if (next.content && activeNote) {
        const db = await getAppDb();
        await syncLinksFromLabels(db, activeNote.id, collectLinkLabels(next.content.blocks));
        setBacklinks(await getBacklinks(db, activeNote.id));
      }
    },
    [saveActiveNote, activeNote]
  );

  const scheduleSave = useCallback(
    (next: { title?: string; content?: EditorDocument; tagNames?: string[] }) => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        void persist(next);
      }, 400);
    },
    [persist]
  );

  const onTitleChange = (value: string) => {
    setTitle(value);
    if (value.trim()) setPadEngaged(true);
    scheduleSave({ title: value, content: document ?? undefined });
  };

  const onDocChange = (doc: EditorDocument) => {
    setDocument(doc);
    if (noteHasBodyContent(doc)) setPadEngaged(true);
    scheduleSave({ title, content: doc });
  };

  const engagePad = useCallback(() => setPadEngaged(true), []);

  const onInsert = (kind: BlockInsertType) => {
    if (!document) return;
    if (!canInsertBlockType(document.blocks, kind)) return;
    onDocChange({ ...document, blocks: [...document.blocks, createBlock(kind)] });
  };

  const insertScriptureLabel = (label: string) => {
    if (!document) return;
    onDocChange({
      ...document,
      blocks: [
        ...document.blocks,
        { id: createBlockId(), type: 'scripture', refId: createBlockId(), label },
      ],
    });
  };

  const appendBlocks = useCallback(
    (blocks: Block[]) => {
      if (!document || !blocks.length) return;
      onDocChange({
        ...document,
        blocks: [...document.blocks, ...blocks],
      });
    },
    // onDocChange closes over document/title; intentional for live append.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [document]
  );

  const restoreDocument = useCallback((doc: EditorDocument) => {
    setDocument(doc);
    scheduleSave({ title, content: doc });
  }, [scheduleSave, title]);

  const closeNote = () => {
    setCurrentNoteId(null);
    router.back();
  };

  const onTagsBlur = () => {
    const tagNames = tagDraft
      .split(/[,#]/)
      .map((t) => t.trim())
      .filter(Boolean);
    scheduleSave({ title, content: document ?? undefined, tagNames });
  };

  const applyTemplate = (templateId: SermonTemplateId) => {
    const tpl = getTemplate(templateId);
    if (!tpl || !document) return;
    const built = tpl.build();
    setDocument(built);
    scheduleSave({ title, content: built });
  };

  const exportNote = async (format: 'pdf' | 'md') => {
    if (!document) return;
    try {
      if (format === 'md') {
        const md = documentToMarkdown(title, document);
        await Share.share({ message: md, title: title || 'note.md' });
        return;
      }
      const html = documentToHtml(title, document);
      const { uri } = await Print.printToFileAsync({ html });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
      } else {
        await Share.share({ url: uri });
      }
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      setNotice({
        title: 'Export',
        message: userFacingError(e, 'Couldn’t export this note.'),
      });
      setSheet('notice');
    }
  };

  const menuActions: ActionSheetItem[] = [
    {
      label: activeNote?.favorite ? 'Remove favorite' : 'Favorite',
      onPress: () => {
        if (activeNote) void toggleFavorite(activeNote.id, !activeNote.favorite);
      },
    },
    {
      label: 'Move to folder…',
      onPress: () => setSheet('move'),
    },
    {
      label: 'Duplicate',
      onPress: () => {
        if (!activeNote) return;
        void duplicateNote(activeNote.id)
          .then((copy) => {
            if (copy) router.replace(`/note/${copy.id}`);
          })
          .catch((e) => {
            setNotice({
              title: 'Duplicate',
              message: userFacingError(e, 'Couldn’t duplicate this note.'),
            });
            setSheet('notice');
          });
      },
    },
    {
      label:
        bottomPaneMode === 'none'
          ? 'Bottom panel…'
          : bottomPaneMode === 'audio'
            ? 'Bottom: Audio'
            : 'Bottom: Bible',
      onPress: () => setSheet('bottom'),
    },
    {
      label: 'Apply template…',
      onPress: () => setTemplateOpen(true),
    },
    {
      label: 'Export Markdown',
      onPress: () => void exportNote('md'),
    },
    {
      label: 'Export PDF',
      onPress: () => void exportNote('pdf'),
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
      onPress: () => {
        if (activeNote) void moveNote(activeNote.id, null);
      },
    },
    ...folders.map((f) => ({
      label: f.name,
      onPress: () => {
        if (activeNote) void moveNote(activeNote.id, f.id);
      },
    })),
  ];

  const deleteActions: ActionSheetItem[] = [
    {
      label: 'Delete note',
      destructive: true,
      onPress: async () => {
        if (activeNote) {
          await deleteNote(activeNote.id);
          router.back();
        }
      },
    },
  ];

  const onMore = () => setSheet('menu');

  const onSplitAreaLayout = useCallback((e: LayoutChangeEvent) => {
    setSplitAreaHeight(e.nativeEvent.layout.height);
  }, []);

  const bottomPaneActions: ActionSheetItem[] = [
    {
      label: bottomPaneMode === 'none' ? 'None · current' : 'None',
      onPress: () => setBottomPaneMode('none'),
    },
    {
      label: bottomPaneMode === 'audio' ? 'Sermon audio · current' : 'Sermon audio',
      onPress: () => setBottomPaneMode('audio'),
    },
    {
      label: bottomPaneMode === 'bible' ? 'Bible · current' : 'Bible',
      onPress: () => setBottomPaneMode('bible'),
    },
    {
      label: bottomPaneMode === 'study' ? 'Study · current' : 'Study',
      onPress: () => setBottomPaneMode('study'),
    },
  ];

  if (loadError) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.surface }]}
        edges={['top', 'bottom']}>
        <View style={styles.loading}>
          <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, textAlign: 'center' }}>
            Couldn&apos;t open note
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
          <Pressable onPress={() => router.back()} style={{ marginTop: 16 }}>
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium }}>Go back</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  if (!document || !activeNote || loadedId.current !== id) {
    return (
      <SafeAreaView
        style={[styles.safe, { backgroundColor: colors.surface }]}
        edges={['top', 'bottom']}>
        <View style={styles.loading}>
          <InkSpinner size={28} color={colors.inkMuted} />
        </View>
      </SafeAreaView>
    );
  }

  const meta = new Date(activeNote.updatedAt).toLocaleDateString(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  const showWikiHint =
    backlinks.length === 0 &&
    !padEngaged &&
    !title.trim() &&
    !noteHasBodyContent(document);

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.surface }]}
      edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.topBar}>
          <Pressable
            onPress={closeNote}
            style={styles.back}
            hitSlop={8}
            accessibilityLabel="Back">
            <ChevronLeft size={headerIcon} color={colors.inkMuted} strokeWidth={2} />
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 15 }}>
              Notes
            </Text>
          </Pressable>
          <View style={styles.topActions}>
            {saving ? (
              <InkSpinner size={Math.round(headerIcon * 0.85)} color={colors.accent} />
            ) : saved ? (
              <Check size={Math.round(headerIcon * 0.85)} color={colors.accent} strokeWidth={2.2} />
            ) : null}
            <Pressable
              onPress={() => void toggleFavorite(activeNote.id, !activeNote.favorite)}
              hitSlop={10}>
              <Star
                size={headerIcon}
                color={colors.inkMuted}
                fill={activeNote.favorite ? colors.inkMuted : 'transparent'}
                strokeWidth={1.75}
              />
            </Pressable>
            <ThemeToggle size={headerIcon} />
            <Pressable onPress={onMore} hitSlop={10}>
              <MoreHorizontal size={headerIcon} color={colors.inkMuted} strokeWidth={1.75} />
            </Pressable>
          </View>
        </View>

        <NoteBottomSplit
          noteId={activeNote.id}
          document={document}
          onDocumentChange={onDocChange}
          onInsertVerse={insertScriptureLabel}
          onAppendBlocks={appendBlocks}
          onRestoreDocument={restoreDocument}
          splitAreaHeight={splitAreaHeight}
          onSplitAreaLayout={onSplitAreaLayout}
          keyboardOffset={bottomPaneMode === 'none' ? 0 : Platform.OS === 'ios' ? 0 : Math.min(keyboardPad, 24)}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{
              flexGrow: 1,
              paddingBottom: space[4] + (bottomPaneMode === 'none' ? keyboardPad : 0),
            }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            nestedScrollEnabled
            automaticallyAdjustKeyboardInsets>
            {/* Header metadata — title / date / tags; hairline only, same surface as pad */}
            <View style={[styles.metaZone, { borderBottomColor: colors.line }]}>
              <TextInput
                value={title}
                onChangeText={onTitleChange}
                onFocus={engagePad}
                placeholder="Title"
                placeholderTextColor={colors.inkFaint}
                style={[
                  styles.titleInput,
                  { color: colors.ink, fontFamily: fonts.uiSemiBold },
                ]}
              />
              <Text style={[styles.meta, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
                {meta}
              </Text>
              <TextInput
                value={tagDraft}
                onChangeText={setTagDraft}
                onFocus={engagePad}
                onBlur={onTagsBlur}
                placeholder="Tags: faith, hope"
                placeholderTextColor={colors.inkFaint}
                style={[styles.tagsInput, { color: colors.inkMuted, fontFamily: fonts.ui }]}
              />
            </View>

            <BlockEditor
              document={document}
              onChange={onDocChange}
              onEngage={engagePad}
              showToolbar={false}
            />

            {backlinks.length > 0 ? (
              <View style={{ paddingHorizontal: space[5], marginTop: space[4] }}>
                <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 13 }}>
                  Linked from
                </Text>
                {backlinks.map((b) => (
                  <Pressable key={b.id} onPress={() => router.push(`/note/${b.id}`)}>
                    <Text
                      style={{
                        color: colors.ink,
                        fontFamily: fonts.uiMedium,
                        marginTop: 8,
                        fontSize: 15,
                      }}>
                      {b.title || 'Untitled'}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : showWikiHint ? (
              <Text
                style={{
                  paddingHorizontal: space[5],
                  marginTop: space[4],
                  color: colors.inkFaint,
                  fontFamily: fonts.ui,
                  fontSize: 13,
                }}>
                Link notes with [[double brackets]]
              </Text>
            ) : null}
          </ScrollView>
        </NoteBottomSplit>

        <BlockToolbar onInsert={onInsert} blocks={document.blocks} />
      </KeyboardAvoidingView>

      <TemplatePicker
        visible={templateOpen}
        onClose={() => setTemplateOpen(false)}
        onSelect={applyTemplate}
      />

      <ActionSheet
        visible={sheet === 'menu'}
        onClose={() => setSheet(null)}
        title="Note"
        actions={menuActions}
      />
      <ActionSheet
        visible={sheet === 'bottom'}
        onClose={() => setSheet(null)}
        title="Bottom panel"
        message="Choose what appears under your note. Drag the handle to resize."
        actions={bottomPaneActions}
      />
      <ActionSheet
        visible={sheet === 'move'}
        onClose={() => setSheet(null)}
        title="Move to folder"
        actions={moveActions}
      />
      <ActionSheet
        visible={sheet === 'delete'}
        onClose={() => setSheet(null)}
        title="Delete this note?"
        message="It will be removed from your device."
        actions={deleteActions}
      />
      <ActionSheet
        visible={sheet === 'notice'}
        onClose={() => setSheet(null)}
        title={notice.title}
        message={notice.message}
        actions={[]}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingTop: space[3] },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingBottom: 10,
  },
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  topActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  metaZone: {
    paddingHorizontal: space[5],
    paddingTop: space[1],
    paddingBottom: space[4],
    marginBottom: space[3],
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  titleInput: {
    ...type.screenTitle,
    padding: 0,
  },
  meta: {
    ...type.label,
    marginTop: 4,
  },
  tagsInput: {
    ...type.label,
    marginTop: 8,
    marginBottom: 0,
    padding: 0,
  },
});
