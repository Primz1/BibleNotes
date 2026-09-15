import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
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

/**
 * Floor for the audio pane.
 *
 * The recorder is a docked strip that already collapses as far as it can — at
 * its floor it has dropped the waveform and is nothing but status, meta and
 * the two controls, which comes to 168px including its tray. Below that there
 * is nothing left to give, so the pane itself has to stop shrinking or the
 * buttons go under the mode bar.
 *
 * Only the audio pane needs this — Bible and Study scroll, so they degrade
 * gracefully at any height.
 */
const AUDIO_PANE_MIN = 176;

/** Fold-away / fold-back timing for the keyboard hand-off. */
const COLLAPSE_MS = 200;
const RESTORE_MS = 240;

type Props = {
  noteId: string;
  document: EditorDocument;
  onDocumentChange: (doc: EditorDocument) => void;
  onInsertVerse: (label: string) => void;
  onAppendBlocks?: (blocks: EditorDocument['blocks']) => void;
  onRestoreDocument?: (doc: EditorDocument) => void;
  splitAreaHeight?: number;
  onSplitAreaLayout?: (e: LayoutChangeEvent) => void;
  /**
   * Soft keyboard is up. The split — bottom pane, handle and mode bar — folds
   * away for the duration so the keyboard takes its place rather than
   * stacking a third surface under the note. See `collapse` below.
   */
  keyboardOpen?: boolean;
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
  keyboardOpen = false,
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
  const [modeBarH, setModeBarH] = useState(0);

  /**
   * 0 = the split as the user left it, 1 = folded away for the keyboard.
   *
   * Typing and a tool pane are two different jobs and the phone only has room
   * for one: with the keyboard up, the note, the pane and the mode bar were
   * three stacked surfaces fighting over a few hundred pixels. So the bottom
   * half slides down and out under the keyboard instead of being yanked off
   * screen, and comes back the same way when the keyboard goes. Nothing
   * unmounts — the pane keeps its state, its scroll position and, for audio,
   * its live recorder. It is only hidden.
   */
  const collapse = useSharedValue(0);
  const collapsed = keyboardOpen;

  useEffect(() => {
    collapse.value = withTiming(collapsed ? 1 : 0, {
      duration: collapsed ? COLLAPSE_MS : RESTORE_MS,
      easing: Easing.out(Easing.cubic),
    });
  }, [collapsed, collapse]);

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
      // The shared value takes every layout — it costs no render and keeps the
      // panes tracking the region exactly while the mode bar folds. The state
      // copy only decides whether there is room to split at all, so it moves
      // in coarse steps: updating it per frame would re-render the Bible list
      // or the recorder a dozen times during a 200ms fold.
      containerH.value = h;
      setMeasuredH((prev) => (Math.abs(prev - h) > 24 ? h : prev));
      onSplitAreaLayout?.(e);
    },
    [containerH, onSplitAreaLayout]
  );

  const onModeBarLayout = useCallback((e: LayoutChangeEvent) => {
    const h = Math.round(e.nativeEvent.layout.height);
    if (h <= 0) return;
    setModeBarH((prev) => (Math.abs(prev - h) > 1 ? h : prev));
  }, []);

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

  // The floor has to be applied in every style that sizes the pane, and the
  // arithmetic inlined in each: a worklet can capture a plain value like
  // `audioMin` but not a shared helper function, which is the rule that took
  // the Search tab down once.
  const audioMin = mode === 'audio' ? AUDIO_PANE_MIN : 0;

  const topStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, containerH.value - DIVIDER_H);
    const bottom = Math.min(usable, Math.max(usable * (1 - ratio.value), audioMin));
    // The editor yields, never the controls — it scrolls and keeps its caret
    // in view, so losing height costs it far less than losing Stop costs the
    // recorder mid-sermon. As the split folds, the note takes back both the
    // handle and the pane in the same motion.
    return { height: containerH.value - (DIVIDER_H + bottom) * (1 - collapse.value) };
  });

  const bottomStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, containerH.value - DIVIDER_H);
    const bottom = Math.min(usable, Math.max(usable * (1 - ratio.value), audioMin));
    return { height: bottom * (1 - collapse.value) };
  });

  /**
   * The pane's content is held at its *uncollapsed* height and slides down
   * inside the pane, which clips it. Letting it re-flow at every intermediate
   * height instead would relayout a Bible list or a recorder strip on every
   * frame — and the audio panel, which sizes its controls against the room it
   * has, would visibly rearrange itself on the way out.
   */
  const bottomInnerStyle = useAnimatedStyle(() => {
    const usable = Math.max(0, containerH.value - DIVIDER_H);
    const bottom = Math.min(usable, Math.max(usable * (1 - ratio.value), audioMin));
    const c = collapse.value;
    return {
      height: bottom,
      opacity: 1 - c,
      transform: [{ translateY: bottom * c * 0.5 }],
    };
  });

  const dividerRestStyle = useAnimatedStyle(() => {
    const c = collapse.value;
    return {
      height: DIVIDER_H * (1 - c),
      opacity: withTiming((isDragging.value ? 0.35 : 1) * (1 - c), { duration: 120 }),
    };
  });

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

  // The mode bar folds with the pane: it belongs to the split, not to the
  // note, and leaving it stranded above the keyboard is exactly the third
  // strip this is meant to remove. Its height is measured rather than
  // hard-coded so it still folds cleanly at any font scale.
  const modeBarStyle = useAnimatedStyle(
    () => (modeBarH <= 0 ? {} : { height: modeBarH * (1 - collapse.value) }),
    [modeBarH]
  );

  const modeBarInnerStyle = useAnimatedStyle(
    () => ({
      opacity: 1 - collapse.value,
      transform: [{ translateY: modeBarH * collapse.value * 0.5 }],
    }),
    [modeBarH]
  );

  const ready = measuredH >= PANE_MIN_HEIGHT * 2 + DIVIDER_H;

  return (
    <View style={styles.root}>
      <View style={styles.splitRegion} onLayout={onRegionLayout} collapsable={false}>
        {paneOpen && ready ? (
          <View style={styles.splitInner} collapsable={false}>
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
                pointerEvents={collapsed ? 'none' : 'auto'}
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
              pointerEvents={collapsed ? 'none' : 'auto'}
              style={[styles.pane, bottomStyle, { backgroundColor: colors.bg }]}
              collapsable={false}>
              {/* No ScrollView around this one. The recorder is a docked
                  strip that sizes itself against the pane, and inside a
                  scroll view it cannot see how much room it has — which is
                  how its buttons ended up clipped behind the mode bar
                  whenever the keyboard shortened the pane. The panel scrolls
                  its own list beneath the strip instead. */}
              <Animated.View style={[styles.paneFill, bottomInnerStyle]}>
                {mode === 'audio' ? (
                  <SermonAudioPanel
                    noteId={noteId}
                    document={document}
                    onDocumentChange={onDocumentChange}
                  />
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
              </Animated.View>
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

      <Animated.View style={[styles.modeBarClip, modeBarStyle]}>
        <Animated.View pointerEvents={collapsed ? 'none' : 'auto'} style={modeBarInnerStyle}>
          <View
            onLayout={onModeBarLayout}
            style={[
              styles.modeBar,
              { borderTopColor: colors.line, backgroundColor: colors.surface },
            ]}>
            {/* Recording and transcription both stay visible from every pane.
                While the keyboard is up this bar is folded away and the note
                screen carries the same pill above the keys instead. */}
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
                      // Ink, not accent: accent is reserved for Scripture.
                      color={active ? colors.ink : colors.inkMuted}
                      strokeWidth={active ? 2.1 : 1.75}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </Animated.View>
      </Animated.View>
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
  /** Fills the split region, so the panes follow it live as the bar folds. */
  splitInner: {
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
  /** Pane content, held at full size while the pane itself clips it away. */
  paneFill: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    overflow: 'hidden',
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
  modeBarClip: {
    overflow: 'hidden',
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
