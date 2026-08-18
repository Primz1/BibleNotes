import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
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
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { BookOpen, Mic, NotebookPen, Search } from 'lucide-react-native';

import { BibleReader } from '@/src/features/bible/BibleReader';
import {
  EDITOR_RATIO_MAX,
  EDITOR_RATIO_MIN,
  PANE_MIN_HEIGHT,
  useNoteUiStore,
  type NoteBottomPaneMode,
} from '@/src/features/notes/noteUiStore';
import { StudyPanel } from '@/src/features/study/StudyPanel';
import { RecordingPill } from '@/src/features/transcription/RecordingPill';
import { SermonAudioPanel } from '@/src/features/transcription/SermonAudioPanel';
import type { EditorDocument } from '@/src/types/blocks';
import { useTheme } from '@/src/theme/ThemeProvider';
import { radius, space } from '@/src/theme/tokens';

/** Handle strip height — matches the mockup grabber rail. */
const DIVIDER_H = 24;

type Props = {
  noteId: string;
  document: EditorDocument;
  onDocumentChange: (doc: EditorDocument) => void;
  onInsertVerse: (label: string) => void;
  onAppendBlocks?: (blocks: EditorDocument['blocks']) => void;
  onRestoreDocument?: (doc: EditorDocument) => void;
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
 * Split form from the design: note on top, tool pane below, drag handle between.
 * Dragging the handle only moves a floating divider live; the two panes hold
 * their size and settle into the new split together with one spring on
 * release — the same drag-then-resize trick real split-screen window
 * managers use, so it stays smooth regardless of how heavy either pane's
 * content is.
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

  // `ratio` is the committed split — it's what actually sizes the two panes,
  // and only ever changes via a spring (a settled handful of frames), never
  // per drag-frame. Resizing two panes with heavy scrollable content (a
  // FlashList, a big BlockEditor) every touch-move frame is what made the
  // old drag feel laggy and let the panes visibly fall out of sync with each
  // other. Instead, the drag only moves a lightweight floating divider
  // (`liveRatio`) — real content stays put and only relayouts once, in a
  // single spring, when the gesture ends. This is the same trick real
  // split-screen window managers use: drag a boundary, resize on release.
  const ratio = useSharedValue(editorRatio);
  const liveRatio = useSharedValue(editorRatio);
  const isDragging = useSharedValue(false);
  const containerH = useSharedValue(0);
  const dragStartRatio = useSharedValue(editorRatio);
  const [measuredH, setMeasuredH] = useState(0);

  useEffect(() => {
    ratio.value = withSpring(editorRatio, {
      damping: 22,
      stiffness: 210,
      mass: 0.8,
    });
    liveRatio.value = editorRatio;
  }, [editorRatio, ratio, liveRatio]);

  const persistRatio = useCallback(
    (next: number) => {
      setRatio(next);
    },
    [setRatio]
  );

  const onRegionLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = Math.round(e.nativeEvent.layout.height);
      if (h <= 0) return;
      containerH.value = h;
      setMeasuredH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
      onSplitAreaLayout?.(e);
    },
    [containerH, onSplitAreaLayout]
  );

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetY([-2, 2])
        .hitSlop({ top: 12, bottom: 12, left: 20, right: 20 })
        .onBegin(() => {
          'worklet';
          dragStartRatio.value = ratio.value;
          liveRatio.value = ratio.value;
          isDragging.value = true;
        })
        .onUpdate((e) => {
          'worklet';
          const h = containerH.value;
          if (h < PANE_MIN_HEIGHT * 2 + DIVIDER_H) return;
          const usable = h - DIVIDER_H;
          const minR = Math.max(EDITOR_RATIO_MIN, PANE_MIN_HEIGHT / usable);
          const maxR = Math.min(EDITOR_RATIO_MAX, 1 - PANE_MIN_HEIGHT / usable);
          const next = dragStartRatio.value + e.translationY / usable;
          liveRatio.value = Math.min(maxR, Math.max(minR, next));
        })
        .onEnd(() => {
          'worklet';
          // Soft snap to dead-center, then settle both panes together.
          // Spring config must be inlined — worklets can't close over module consts.
          const settled =
            Math.abs(liveRatio.value - 0.5) < 0.035 ? 0.5 : liveRatio.value;
          ratio.value = withSpring(settled, {
            damping: 22,
            stiffness: 210,
            mass: 0.8,
          });
          isDragging.value = false;
          runOnJS(persistRatio)(settled);
        }),
    [containerH, dragStartRatio, isDragging, liveRatio, persistRatio, ratio]
  );

  const topStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, containerH.value - DIVIDER_H);
    return { height: usable * ratio.value };
  });

  const bottomStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, containerH.value - DIVIDER_H);
    return { height: usable * (1 - ratio.value) };
  });

  const dividerRestStyle = useAnimatedStyle(() => ({
    opacity: withTiming(isDragging.value ? 0.35 : 1, { duration: 120 }),
  }));

  const ghostDividerStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, containerH.value - DIVIDER_H);
    return {
      opacity: withTiming(isDragging.value ? 1 : 0, { duration: 100 }),
      transform: [{ translateY: usable * liveRatio.value }],
    };
  });

  const grabberStyle = useAnimatedStyle(() => ({
    transform: [{ scaleX: withTiming(isDragging.value ? 1.3 : 1, { duration: 140 }) }],
    backgroundColor: isDragging.value ? colors.accent : colors.inkFaint,
  }));

  const dimStyle = useAnimatedStyle(() => ({
    opacity: withTiming(isDragging.value ? 0.14 : 0, { duration: 120 }),
  }));

  const ready = measuredH >= PANE_MIN_HEIGHT * 2 + DIVIDER_H;

  return (
    <View style={[styles.root, keyboardOffset > 0 ? { paddingBottom: keyboardOffset } : null]}>
      <View style={styles.splitRegion} onLayout={onRegionLayout} collapsable={false}>
        {paneOpen && ready ? (
          <View style={{ height: measuredH, overflow: 'hidden' }} collapsable={false}>
            {/* Top: note — scrolls inside its allocated height. Stays fixed-size
                during a drag; only relayouts once, on release. */}
            <Animated.View style={[styles.pane, topStyle]} collapsable={false}>
              <View style={styles.paneBody}>{children}</View>
              <Animated.View
                pointerEvents="none"
                style={[styles.dim, { backgroundColor: colors.ink }, dimStyle]}
              />
            </Animated.View>

            {/* Handle — drag to resize both panes. Dims while a drag is live;
                the floating ghost handle below tracks the finger instead. */}
            <GestureDetector gesture={pan}>
              <Animated.View
                style={[
                  styles.divider,
                  {
                    backgroundColor: colors.surface,
                    borderTopColor: colors.line,
                    borderBottomColor: colors.line,
                  },
                  dividerRestStyle,
                ]}
                accessibilityLabel="Resize split"
                accessibilityRole="adjustable">
                <Animated.View style={[styles.grabber, grabberStyle]} />
              </Animated.View>
            </GestureDetector>

            {/* Bottom: bible / study / audio — independent scroll */}
            <Animated.View
              style={[styles.pane, bottomStyle, { backgroundColor: colors.bg }]}
              collapsable={false}>
              <View style={styles.paneBody}>
                {mode === 'audio' ? (
                  <ScrollView
                    style={styles.paneScroll}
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
              <Animated.View
                pointerEvents="none"
                style={[styles.dim, { backgroundColor: colors.ink }, dimStyle]}
              />
            </Animated.View>

            {/* Ghost handle — the only thing that actually moves live with the
                finger. Floats above both panes at the drag position so the
                split reads as one continuous motion instead of the content
                lagging behind, the way real split-screen dividers behave. */}
            <Animated.View
              pointerEvents="none"
              style={[
                styles.ghostDivider,
                { backgroundColor: colors.surface, shadowColor: colors.ink },
                ghostDividerStyle,
              ]}>
              <View style={[styles.grabber, { backgroundColor: colors.accent }]} />
            </Animated.View>
          </View>
        ) : (
          <View style={styles.paneBody}>{children}</View>
        )}
      </View>

      <View
        style={[
          styles.modeBar,
          { borderTopColor: colors.line, backgroundColor: colors.surface },
        ]}>
        {/* Recording and transcription both stay visible from every pane. */}
        {mode !== 'audio' ? <RecordingPill onOpen={() => setMode('audio')} /> : null}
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
  root: {
    flex: 1,
    minHeight: 0,
  },
  splitRegion: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  pane: {
    overflow: 'hidden',
  },
  paneBody: {
    flex: 1,
    minHeight: 0,
    overflow: 'hidden',
  },
  paneScroll: {
    flex: 1,
  },
  divider: {
    height: DIVIDER_H,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    zIndex: 5,
    elevation: 4,
  },
  grabber: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  dim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    opacity: 0,
  },
  ghostDivider: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: DIVIDER_H,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.18,
    shadowRadius: 6,
    elevation: 8,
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
