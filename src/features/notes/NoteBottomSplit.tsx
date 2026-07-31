import { useMemo, useRef, type ReactNode } from 'react';
import {
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { BookOpen, Mic, NotebookPen } from 'lucide-react-native';

import { BibleReader } from '@/src/features/bible/BibleReader';
import {
  EDITOR_RATIO_MAX,
  EDITOR_RATIO_MIN,
  useNoteUiStore,
  type NoteBottomPaneMode,
} from '@/src/features/notes/noteUiStore';
import { SermonAudioPanel } from '@/src/features/transcription/SermonAudioPanel';
import type { EditorDocument } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { radius, space } from '@/src/theme/tokens';

type Props = {
  noteId: string;
  document: EditorDocument;
  onDocumentChange: (doc: EditorDocument) => void;
  onInsertVerse: (label: string) => void;
  /** Height of the split region (editor + bottom pane), used for drag math. */
  splitAreaHeight: number;
  onSplitAreaLayout: (e: LayoutChangeEvent) => void;
  children: ReactNode;
};

/** Icon rail: note pad / sermon mic / Bible — inspired by 21st Flexnative icon-only tabs. */
const MODES: {
  id: NoteBottomPaneMode;
  label: string;
  Icon: typeof NotebookPen;
}[] = [
  { id: 'none', label: 'Note only', Icon: NotebookPen },
  { id: 'audio', label: 'Sermon audio', Icon: Mic },
  { id: 'bible', label: 'Bible', Icon: BookOpen },
];

/**
 * Note editor + optional bottom pane (sermon audio / Bible) with a draggable
 * split and a compact icon mode switcher. Preferences live in `noteUiStore`.
 */
export function NoteBottomSplit({
  noteId,
  document,
  onDocumentChange,
  onInsertVerse,
  splitAreaHeight,
  onSplitAreaLayout,
  children,
}: Props) {
  const { colors } = useTheme();
  const mode = useNoteUiStore((s) => s.bottomPaneMode);
  const editorRatio = useNoteUiStore((s) => s.editorSplitRatio);
  const setMode = useNoteUiStore((s) => s.setBottomPaneMode);
  const setRatio = useNoteUiStore((s) => s.setEditorSplitRatio);

  const paneOpen = mode !== 'none';
  const dragStartRatio = useRef(editorRatio);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 2,
        onPanResponderGrant: () => {
          dragStartRatio.current = useNoteUiStore.getState().editorSplitRatio;
        },
        onPanResponderMove: (_, g) => {
          const h = splitAreaHeight;
          if (h < 80) return;
          const next = dragStartRatio.current + g.dy / h;
          setRatio(Math.min(EDITOR_RATIO_MAX, Math.max(EDITOR_RATIO_MIN, next)));
        },
      }),
    [setRatio, splitAreaHeight]
  );

  return (
    <View style={styles.root}>
      <View style={styles.splitRegion} onLayout={onSplitAreaLayout}>
        <View style={{ flex: paneOpen ? editorRatio : 1, minHeight: 0 }}>{children}</View>

        {paneOpen ? (
          <>
            <View
              {...panResponder.panHandlers}
              style={[styles.divider, { backgroundColor: colors.surface, borderColor: colors.line }]}
              accessibilityLabel="Resize panel"
              accessibilityRole="adjustable">
              <View style={[styles.grabber, { backgroundColor: colors.inkFaint }]} />
            </View>
            <View
              style={{
                flex: 1 - editorRatio,
                minHeight: 0,
                backgroundColor: colors.bg,
                borderTopColor: colors.line,
                borderTopWidth: StyleSheet.hairlineWidth,
              }}>
              {mode === 'audio' ? (
                <ScrollView
                  style={{ flex: 1 }}
                  keyboardShouldPersistTaps="handled"
                  contentContainerStyle={{ paddingBottom: space[3] }}>
                  <SermonAudioPanel
                    noteId={noteId}
                    document={document}
                    onDocumentChange={onDocumentChange}
                  />
                </ScrollView>
              ) : null}
              {mode === 'bible' ? (
                <BibleReader compact onInsertVerse={onInsertVerse} />
              ) : null}
            </View>
          </>
        ) : null}
      </View>

      <View
        style={[
          styles.modeBar,
          { borderTopColor: colors.line, backgroundColor: colors.surface },
        ]}>
        <View
          style={[styles.segment, { backgroundColor: colors.surfaceSunken }]}
          accessibilityRole="tablist">
          {MODES.map((m) => {
            const active = mode === m.id;
            const Icon = m.Icon;
            return (
              <Pressable
                key={m.id}
                onPress={() => setMode(m.id)}
                hitSlop={4}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={m.label}
                style={({ pressed }) => [
                  styles.segmentItem,
                  active
                    ? {
                        backgroundColor: colors.surface,
                        borderColor: colors.line,
                      }
                    : { borderColor: 'transparent' },
                  { opacity: pressed && !active ? 0.7 : 1 },
                ]}>
                <Icon
                  size={18}
                  color={active ? colors.accent : colors.inkMuted}
                  strokeWidth={active ? 2.1 : 1.75}
                />
              </Pressable>
            );
          })}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, minHeight: 0 },
  splitRegion: { flex: 1, minHeight: 0 },
  divider: {
    height: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  modeBar: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space[5],
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  segment: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    padding: 3,
    gap: 2,
  },
  segmentItem: {
    width: 44,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
