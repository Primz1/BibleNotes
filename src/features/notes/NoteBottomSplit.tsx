import { useCallback, useEffect, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { BookOpen, Mic, NotebookPen, Search } from 'lucide-react-native';

import { BibleReader } from '@/src/features/bible/BibleReader';
import {
  EDITOR_RATIO_DEFAULT,
  EDITOR_RATIO_MAX,
  EDITOR_RATIO_MIN,
  PANE_MIN_HEIGHT,
  useNoteUiStore,
  type NoteBottomPaneMode,
} from '@/src/features/notes/noteUiStore';
import { StudyPanel } from '@/src/features/study/StudyPanel';
import { SermonAudioPanel } from '@/src/features/transcription/SermonAudioPanel';
import type { EditorDocument } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { radius, space } from '@/src/theme/tokens';

const DIVIDER_H = 20;

type Props = {
  noteId: string;
  document: EditorDocument;
  onDocumentChange: (doc: EditorDocument) => void;
  onInsertVerse: (label: string) => void;
  onAppendBlocks?: (blocks: EditorDocument['blocks']) => void;
  onRestoreDocument?: (doc: EditorDocument) => void;
  /** Kept for callers; measurement is owned here now. */
  splitAreaHeight?: number;
  onSplitAreaLayout?: (e: LayoutChangeEvent) => void;
  keyboardOffset?: number;
  children: ReactNode;
};

const MODES: {
  id: NoteBottomPaneMode;
  label: string;
  Icon: typeof NotebookPen;
}[] = [
  { id: 'none', label: 'Note only', Icon: NotebookPen },
  { id: 'audio', label: 'Sermon audio', Icon: Mic },
  { id: 'bible', label: 'Bible', Icon: BookOpen },
  { id: 'study', label: 'Study', Icon: Search },
];

/**
 * Note editor + bottom pane sharing one measured column.
 * A single Reanimated `ratio` drives both pane heights so they move together
 * (no absolute overlay). Content inside each pane scrolls within its clip.
 */
export function NoteBottomSplit({
  noteId,
  document,
  onDocumentChange,
  onInsertVerse,
  onAppendBlocks,
  onRestoreDocument,
  onSplitAreaLayout,
  keyboardOffset = 0,
  children,
}: Props) {
  const { colors } = useTheme();
  const mode = useNoteUiStore((s) => s.bottomPaneMode);
  const editorRatio = useNoteUiStore((s) => s.editorSplitRatio);
  const setMode = useNoteUiStore((s) => s.setBottomPaneMode);
  const setRatio = useNoteUiStore((s) => s.setEditorSplitRatio);

  const paneOpen = mode !== 'none';

  /** Source of truth while dragging — never write React state mid-gesture. */
  const ratio = useSharedValue(editorRatio);
  const containerH = useSharedValue(0);
  const dragStartRatio = useSharedValue(editorRatio);

  useEffect(() => {
    ratio.value = editorRatio;
  }, [editorRatio, ratio]);

  const persistRatio = useCallback(
    (next: number) => {
      setRatio(next);
    },
    [setRatio]
  );

  const onRegionLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = e.nativeEvent.layout.height;
      containerH.value = h;
      onSplitAreaLayout?.(e);
    },
    [containerH, onSplitAreaLayout]
  );

  const pan = Gesture.Pan()
    .activeOffsetY([-2, 2])
    .onBegin(() => {
      'worklet';
      dragStartRatio.value = ratio.value;
    })
    .onUpdate((e) => {
      'worklet';
      const h = containerH.value;
      if (h < PANE_MIN_HEIGHT * 2 + DIVIDER_H) return;
      const usable = h - DIVIDER_H;
      // Clamp so neither pane collapses below ~120pt.
      const minR = Math.max(EDITOR_RATIO_MIN, PANE_MIN_HEIGHT / usable);
      const maxR = Math.min(EDITOR_RATIO_MAX, 1 - PANE_MIN_HEIGHT / usable);
      const next = dragStartRatio.value + e.translationY / usable;
      ratio.value = Math.min(maxR, Math.max(minR, next));
    })
    .onEnd(() => {
      'worklet';
      runOnJS(persistRatio)(ratio.value);
    });

  // Explicit pixel heights from one ratio — both panes always sum to (H - D).
  const topStyle = useAnimatedStyle(() => {
    const h = containerH.value;
    if (h <= 0) {
      return { flex: 1, minHeight: 0, overflow: 'hidden' as const };
    }
    const usable = Math.max(0, h - DIVIDER_H);
    return {
      height: usable * ratio.value,
      maxHeight: usable * ratio.value,
      minHeight: 0,
      flexGrow: 0,
      flexShrink: 0,
      overflow: 'hidden' as const,
    };
  });

  const bottomStyle = useAnimatedStyle(() => {
    const h = containerH.value;
    if (h <= 0) {
      return { flex: 1, minHeight: 0, overflow: 'hidden' as const };
    }
    const usable = Math.max(0, h - DIVIDER_H);
    return {
      height: usable * (1 - ratio.value),
      maxHeight: usable * (1 - ratio.value),
      minHeight: 0,
      flexGrow: 0,
      flexShrink: 0,
      overflow: 'hidden' as const,
    };
  });

  return (
    <View style={[styles.root, keyboardOffset > 0 ? { paddingBottom: keyboardOffset } : null]}>
      <View style={styles.splitRegion} onLayout={onRegionLayout} collapsable={false}>
        {paneOpen ? (
          <>
            <Animated.View style={topStyle} collapsable={false}>
              {/* Bound the editor so it scrolls inside the shrunk viewport */}
              <View style={styles.paneFill} collapsable={false}>
                {children}
              </View>
            </Animated.View>

            <GestureDetector gesture={pan}>
              <Animated.View
                style={[
                  styles.divider,
                  { backgroundColor: colors.surface, borderBottomColor: colors.line },
                ]}
                accessibilityLabel="Resize panel"
                accessibilityRole="adjustable">
                <View style={[styles.grabber, { backgroundColor: colors.inkFaint }]} />
              </Animated.View>
            </GestureDetector>

            <Animated.View
              style={[bottomStyle, { backgroundColor: colors.bg }]}
              collapsable={false}>
              <View style={styles.paneFill} collapsable={false}>
                {mode === 'audio' ? (
                  <ScrollView
                    style={styles.paneFill}
                    keyboardShouldPersistTaps="handled"
                    nestedScrollEnabled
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
                {mode === 'study' ? (
                  <StudyPanel
                    compact
                    noteId={noteId}
                    liveDocument={document}
                    onAppendBlocks={onAppendBlocks}
                    onRestoreDocument={onRestoreDocument}
                  />
                ) : null}
              </View>
            </Animated.View>
          </>
        ) : (
          <View style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>{children}</View>
        )}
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
                onPress={() => {
                  if (m.id !== 'none') {
                    ratio.value =
                      useNoteUiStore.getState().splitRatioByMode[m.id] ??
                      EDITOR_RATIO_DEFAULT;
                  }
                  setMode(m.id);
                }}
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
  splitRegion: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  paneFill: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  divider: {
    height: DIVIDER_H,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 2,
  },
  grabber: {
    width: 44,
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
