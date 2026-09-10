import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BackHandler,
  Keyboard,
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
import {
  findOrCreateNoteByTitle,
  getBacklinks,
  syncLinksFromLabels,
  upsertNoteLink,
} from '@/src/database/app/links';
import { useFoldersStore } from '@/src/features/folders/store';
import { BlockEditor, type BlockEditorHandle } from '@/src/features/notes/BlockEditor';
import { BlockToolbar, type BlockInsertType, type FormatOptions } from '@/src/features/notes/BlockToolbar';
import { NoteBottomSplit } from '@/src/features/notes/NoteBottomSplit';
import { noteHasScriptureRef } from '@/src/features/notes/scriptureRefs';
import { hydrateNoteUi, useNoteUiStore } from '@/src/features/notes/noteUiStore';
import { useNotesStore } from '@/src/features/notes/store';
import { useEditorHistory } from '@/src/features/notes/useEditorHistory';
import { TemplatePicker } from '@/src/features/sermon/TemplatePicker';
import { getTemplate, type SermonTemplateId } from '@/src/features/sermon/templates';
import { documentToHtml, documentToMarkdown } from '@/src/services/export';
import type { Block, EditorDocument } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import { insertNoteReference } from '@/src/database/app/references';
import { useBibleStore } from '@/src/features/bible/store';
import { useLiveDetectionStore } from '@/src/features/transcription/live/liveDetectionStore';
import { RecordingPill } from '@/src/features/transcription/RecordingPill';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space, type } from '@/src/theme/tokens';
import { parseReference } from '@/src/utils/parseReference';
import { useLayoutScale } from '@/src/utils/scale';
import { userFacingError } from '@/src/utils/userFacingError';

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
      return (
        (block.label ?? '').trim().length > 0 || (block.note ?? '').trim().length > 0
      );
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
  const [speaker, setSpeaker] = useState('');
  const [document, setDocument] = useState<EditorDocument | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [sheet, setSheet] = useState<
    'menu' | 'move' | 'delete' | 'notice' | 'bottom' | 'createLink' | null
  >(null);
  const [notice, setNotice] = useState({ title: '', message: '' });
  const [backlinks, setBacklinks] = useState<{ id: string; title: string }[]>([]);
  /**
   * [[link]] labels with no note behind them yet. Autosave no longer conjures
   * one per label — that turned every keystroke inside the brackets into a
   * throwaway note — so creating the target is an explicit, confirmed step.
   */
  const [unresolvedLinks, setUnresolvedLinks] = useState<string[]>([]);
  const [pendingLinkLabel, setPendingLinkLabel] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [splitAreaHeight, setSplitAreaHeight] = useState(0);
  const [keyboardPad, setKeyboardPad] = useState(0);
  const [padEngaged, setPadEngaged] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedId = useRef<string | null>(null);
  const editorRef = useRef<BlockEditorHandle>(null);
  const bottomPaneMode = useNoteUiStore((s) => s.bottomPaneMode);
  const setBottomPaneMode = useNoteUiStore((s) => s.setBottomPaneMode);
  const setCurrentNoteId = useNoteUiStore((s) => s.setCurrentNoteId);
  const history = useEditorHistory(typeof id === 'string' ? id : undefined);
  const applyingHistory = useRef(false);
  const translation = useBibleStore((s) => s.translation);

  useEffect(() => {
    void hydrateNoteUi();
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = Keyboard.addListener(showEvent, (e) => {
      setKeyboardPad(e.endCoordinates.height);
    });
    const onHide = Keyboard.addListener(hideEvent, () => setKeyboardPad(0));
    return () => {
      onShow.remove();
      onHide.remove();
    };
  }, []);

  // Back closes the open bottom pane (Bible / Study / Audio) before it leaves
  // the note. Without this, opening a pane to look something up was one back
  // press from losing the note entirely — the panel is the thing back should
  // undo, same as TopicBrowser and BibleReader already do for their own
  // overlays. Re-registers whenever the mode changes, so a handler that opens
  // *inside* the pane (e.g. TopicBrowser's own open-topic handler) still gets
  // first refusal — BackHandler tries the most recently added listener first.
  useEffect(() => {
    if (bottomPaneMode === 'none') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setBottomPaneMode('none');
      return true;
    });
    return () => sub.remove();
  }, [bottomPaneMode, setBottomPaneMode]);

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
        setSpeaker(note.speaker ?? '');
        setDocument(note.content);
        setPadEngaged(false);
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
    async (next: {
      title?: string;
      speaker?: string;
      content?: EditorDocument;
      tagNames?: string[];
    }) => {
      await saveActiveNote({
        title: next.title,
        speaker: next.speaker,
        content: next.content,
        tagNames: next.tagNames,
      });
      if (next.content && activeNote) {
        const db = await getAppDb();
        const missing = await syncLinksFromLabels(
          db,
          activeNote.id,
          collectLinkLabels(next.content.blocks)
        );
        setUnresolvedLinks(missing);
        setBacklinks(await getBacklinks(db, activeNote.id));
      }
    },
    [saveActiveNote, activeNote]
  );

  /** Confirmed creation of a [[link]] target. Never runs off autosave. */
  const createLinkedNote = useCallback(
    async (label: string) => {
      if (!activeNote) return;
      try {
        const db = await getAppDb();
        const targetId = await findOrCreateNoteByTitle(db, label);
        await upsertNoteLink(db, activeNote.id, targetId);
        setUnresolvedLinks((prev) => prev.filter((l) => l !== label));
        setBacklinks(await getBacklinks(db, activeNote.id));
        await useNotesStore.getState().loadNotes();
      } catch (e) {
        Sentry.captureException(e);
        setNotice({ title: 'Link', message: userFacingError(e, 'Couldn’t create that note.') });
        setSheet('notice');
      }
    },
    [activeNote]
  );

  const scheduleSave = useCallback(
    (next: {
      title?: string;
      speaker?: string;
      content?: EditorDocument;
      tagNames?: string[];
    }) => {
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
    scheduleSave({ title: value, speaker, content: document ?? undefined });
  };

  const onSpeakerChange = (value: string) => {
    setSpeaker(value);
    if (value.trim()) setPadEngaged(true);
    scheduleSave({ title, speaker: value, content: document ?? undefined });
  };

  const onDocChange = (doc: EditorDocument) => {
    if (!applyingHistory.current && document) {
      history.record(document);
    }
    setDocument(doc);
    if (noteHasBodyContent(doc)) setPadEngaged(true);
    scheduleSave({ title, speaker, content: doc });
  };

  const engagePad = useCallback(() => setPadEngaged(true), []);

  const onInsert = (kind: BlockInsertType, opts?: FormatOptions) => {
    if (document) history.recordNow(document);
    editorRef.current?.applyFormat(kind, opts);
  };

  const onUndo = () => {
    if (!document) return;
    const prev = history.undo(document);
    if (!prev) return;
    applyingHistory.current = true;
    setDocument(prev);
    scheduleSave({ title, speaker, content: prev });
    applyingHistory.current = false;
  };

  const onRedo = () => {
    if (!document) return;
    const next = history.redo(document);
    if (!next) return;
    applyingHistory.current = true;
    setDocument(next);
    scheduleSave({ title, speaker, content: next });
    applyingHistory.current = false;
  };

  const insertScriptureLabel = (label: string) => {
    if (!document) return;
    if (noteHasScriptureRef(document.blocks, label)) return;
    history.recordNow(document);
    const parsed = parseReference(label);
    onDocChange({
      ...document,
      blocks: [
        ...document.blocks,
        {
          id: createBlockId(),
          type: 'scripture',
          refId: createBlockId(),
          label: parsed?.label ?? label,
          note: '',
        },
      ],
    });
  };

  const appendBlocks = useCallback(
    (blocks: Block[]) => {
      if (!document || !blocks.length) return;
      history.recordNow(document);
      const merged: Block[] = [];
      for (const b of blocks) {
        if (b.type === 'scripture') {
          const label = b.label ?? '';
          if (noteHasScriptureRef(document.blocks, label)) continue;
          if (noteHasScriptureRef(merged, label)) continue;
        }
        merged.push(b);
      }
      if (!merged.length) return;
      onDocChange({
        ...document,
        blocks: [...document.blocks, ...merged],
      });
    },
    // onDocChange closes over document/title; intentional for live append.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [document, history]
  );

  /**
   * Place ribbon verses found by live detection while the sermon is running.
   *
   * The detector lives in `RecorderHost` at the app root, which has no
   * document, so it queues and this drains. If the note was off screen while
   * the queue filled — the split switched to Bible, or you stepped out — the
   * pending verses land together when it remounts, still in preaching order.
   *
   * `appendBlocks` already refuses a scripture block whose reference is
   * present, so a verse placed live is not duplicated when the full transcript
   * is added at stop.
   */
  const liveQueued = useLiveDetectionStore((s) => s.queue.length);
  useEffect(() => {
    if (!document || liveQueued === 0 || typeof id !== 'string') return;
    const found = useLiveDetectionStore.getState().drain(id);
    if (!found.length) return;

    appendBlocks(
      found.map((ref) => ({
        id: createBlockId(),
        type: 'scripture' as const,
        refId: createBlockId(),
        label: ref.label,
        note: '',
      }))
    );
    useLiveDetectionStore.getState().markInserted(found.length);

    // Keep the reference searchable, the same as a verse inserted from the
    // detected-references strip.
    void (async () => {
      try {
        const db = await getAppDb();
        for (const ref of found) {
          await insertNoteReference(db, {
            noteId: id,
            bookId: ref.bookId,
            chapter: ref.chapter,
            verseStart: ref.verseStart,
            verseEnd: ref.verseEnd,
            translation,
          });
        }
      } catch (e) {
        Sentry.captureException(e);
      }
    })();
  }, [liveQueued, document, id, appendBlocks, translation]);

  const restoreDocument = useCallback(
    (doc: EditorDocument) => {
      if (document) history.recordNow(document);
      setDocument(doc);
      scheduleSave({ title, speaker, content: doc });
    },
    [scheduleSave, title, speaker, document, history]
  );

  const closeNote = () => {
    setCurrentNoteId(null);
    router.back();
  };

  const applyTemplate = (templateId: SermonTemplateId) => {
    const tpl = getTemplate(templateId);
    if (!tpl || !document) return;
    history.recordNow(document);
    const built = tpl.build();
    setDocument(built);
    scheduleSave({ title, speaker, content: built });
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

  // Lift the 6 insert buttons above the soft keyboard. When the keyboard is
  // open we drop the bottom safe-area edge so this pad sits flush on the keys.
  const keyboardOpen = keyboardPad > 0;
  const toolbarKeyboardLift = keyboardOpen ? keyboardPad : 0;

  return (
    <SafeAreaView
      style={[styles.safe, { backgroundColor: colors.surface }]}
      edges={keyboardOpen ? ['top'] : ['top', 'bottom']}>
      <View style={styles.kav}>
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

        <View style={styles.splitHost}>
          <NoteBottomSplit
            noteId={activeNote.id}
            document={document}
            onDocumentChange={onDocChange}
            onInsertVerse={insertScriptureLabel}
            onAppendBlocks={appendBlocks}
            onRestoreDocument={restoreDocument}
            splitAreaHeight={splitAreaHeight}
            onSplitAreaLayout={onSplitAreaLayout}
            keyboardOpen={keyboardOpen}>
            <ScrollView
              style={styles.editorScroll}
              contentContainerStyle={{
                flexGrow: 1,
                // Toolbar already sits above the keyboard; only a small pad for the last line.
                paddingBottom: space[4],
              }}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              nestedScrollEnabled
              automaticallyAdjustKeyboardInsets>
            {/* Header metadata — title / speaker / date */}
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
              <TextInput
                value={speaker}
                onChangeText={onSpeakerChange}
                onFocus={engagePad}
                placeholder="Speaker"
                placeholderTextColor={colors.inkFaint}
                style={[styles.speakerInput, { color: colors.inkMuted, fontFamily: fonts.ui }]}
              />
              <Text style={[styles.meta, { color: colors.inkMuted, fontFamily: fonts.ui }]}>
                {meta}
              </Text>
            </View>

            <BlockEditor
              ref={editorRef}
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
            ) : null}

            {unresolvedLinks.length > 0 ? (
              <View style={{ paddingHorizontal: space[5], marginTop: space[4] }}>
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontFamily: fonts.uiMedium,
                    fontSize: 13,
                  }}>
                  Not created yet
                </Text>
                {unresolvedLinks.map((label) => (
                  <Pressable
                    key={label}
                    onPress={() => {
                      setPendingLinkLabel(label);
                      setSheet('createLink');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Create a note titled ${label}`}>
                    <Text
                      style={{
                        color: colors.accent,
                        fontFamily: fonts.uiMedium,
                        marginTop: 8,
                        fontSize: 15,
                      }}>
                      {label}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : null}

            {showWikiHint ? (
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
        </View>

        <View style={{ paddingBottom: toolbarKeyboardLift }}>
          {/* The split folds away while you type, and the mode bar — which
              normally carries the recording pill — goes with it. This is that
              pill, moved to the one strip still on screen, so a live mic is
              never running with nothing to say so. */}
          {keyboardOpen ? (
            <RecordingPill
              variant="bar"
              onOpen={() => {
                Keyboard.dismiss();
                setBottomPaneMode('audio');
              }}
            />
          ) : null}
          <BlockToolbar
            onInsert={onInsert}
            onUndo={onUndo}
            onRedo={onRedo}
            canUndo={history.canUndo}
            canRedo={history.canRedo}
            blocks={document.blocks}
          />
        </View>
      </View>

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
        visible={sheet === 'createLink'}
        onClose={() => {
          setSheet(null);
          setPendingLinkLabel(null);
        }}
        title={`Create “${pendingLinkLabel ?? ''}”?`}
        message="A new note with this title will be created and linked from here."
        actions={[
          {
            label: 'Create note',
            onPress: () => {
              const label = pendingLinkLabel;
              setSheet(null);
              setPendingLinkLabel(null);
              if (label) void createLinkedNote(label);
            },
          },
        ]}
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
  kav: { flex: 1, minHeight: 0 },
  splitHost: { flex: 1, minHeight: 0 },
  editorScroll: { flex: 1 },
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
  speakerInput: {
    ...type.label,
    marginTop: 8,
    marginBottom: 0,
    padding: 0,
  },
});
