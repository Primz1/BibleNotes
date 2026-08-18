import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius } from '@/src/theme/tokens';

/** Below this many verses the list is a couple of flicks — a scrubber is clutter. */
export const SCRUBBER_MIN_VERSES = 12;

const RAIL_W = 24;
const THUMB_H = 42;
const THUMB_W = 4;
/** How long the thumb lingers after scrolling stops. */
export const SCRUBBER_IDLE_FADE_MS = 1100;

type Props = {
  /** Number of rows in the list. */
  count: number;
  /** 0–1 scroll position, written by the list's scroll handler. */
  fraction: SharedValue<number>;
  /**
   * True while a drag is in flight. Owned by the parent so its scroll handler
   * can stand down — otherwise each `scrollToIndex` echoes back through
   * `onScroll` and yanks the thumb to the row boundary under the finger.
   */
  dragging: SharedValue<boolean>;
  /**
   * True while the list is actively scrolling. The thumb is invisible at rest
   * so the reader has no persistent furniture down its edge — it appears when
   * you scroll and fades once you stop.
   */
  visible: SharedValue<boolean>;
  /** Jump the list to a row. */
  onSeek: (index: number) => void;
  /** Text for the bubble — the verse number at this row. */
  labelForIndex: (index: number) => string;
};

/**
 * Drag rail for moving through a chapter quickly.
 *
 * Psalm 119 is 176 verses; reaching the end by flicking takes a dozen swipes.
 * Dragging this rail crosses the whole chapter in one gesture, with a bubble
 * naming the verse you're about to land on.
 *
 * Seeking is by row index rather than pixel offset. Verse rows vary in height
 * — a one-line verse next to a five-line one — so a pixel mapping would drift
 * against the real content, while `scrollToIndex` always lands true.
 */
export function VerseScrubber({
  count,
  fraction,
  dragging,
  visible,
  onSeek,
  labelForIndex,
}: Props) {
  const { colors } = useTheme();
  const [bubble, setBubble] = useState<string | null>(null);

  const railHeight = useSharedValue(0);
  /** Last index handed to the list, so a drag doesn't re-seek the same row. */
  const lastIndex = useSharedValue(-1);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const h = Math.round(e.nativeEvent.layout.height);
      if (h <= 0) return;
      railHeight.value = h;
    },
    [railHeight]
  );

  const seek = useCallback(
    (index: number) => {
      onSeek(index);
      setBubble(labelForIndex(index));
    },
    [labelForIndex, onSeek]
  );

  const clearBubble = useCallback(() => setBubble(null), []);

  const pan = useMemo(() => {
    /** y within the rail → row index. Shared by the initial touch and the drag. */
    const scrubTo = (y: number) => {
      'worklet';
      const h = railHeight.value;
      if (h <= THUMB_H || count <= 1) return;
      const travel = h - THUMB_H;
      const clamped = Math.min(travel, Math.max(0, y - THUMB_H / 2));
      const f = clamped / travel;
      fraction.value = f;
      const index = Math.min(count - 1, Math.max(0, Math.round(f * (count - 1))));
      // Rows repeat as the thumb crosses them; only seek when the row changes.
      if (index !== lastIndex.value) {
        lastIndex.value = index;
        runOnJS(seek)(index);
      }
    };

    return (
      Gesture.Pan()
        // The rail is a deliberate target, so react on touch rather than
        // waiting for movement — tapping partway down should jump there.
        .minDistance(0)
        .onBegin((e) => {
          'worklet';
          dragging.value = true;
          lastIndex.value = -1;
          scrubTo(e.y);
        })
        .onUpdate((e) => {
          'worklet';
          scrubTo(e.y);
        })
        .onFinalize(() => {
          'worklet';
          dragging.value = false;
          lastIndex.value = -1;
          runOnJS(clearBubble)();
        })
    );
  }, [clearBubble, count, dragging, fraction, lastIndex, railHeight, seek]);

  const thumbStyle = useAnimatedStyle(() => {
    const travel = Math.max(0, railHeight.value - THUMB_H);
    // Idle: gone. Scrolling: a faint hint. Dragging: solid enough to hold on to.
    const target = dragging.value ? 0.85 : visible.value ? 0.3 : 0;
    return {
      opacity: withTiming(target, { duration: dragging.value ? 90 : 260 }),
      transform: [
        { translateY: travel * Math.min(1, Math.max(0, fraction.value)) },
        { scaleX: withTiming(dragging.value ? 2 : 1, { duration: 120 }) },
      ],
      backgroundColor: dragging.value ? colors.accent : colors.inkMuted,
    };
  });

  const bubbleStyle = useAnimatedStyle(() => {
    const travel = Math.max(0, railHeight.value - THUMB_H);
    return {
      opacity: withTiming(dragging.value ? 1 : 0, { duration: 110 }),
      transform: [
        { translateY: travel * Math.min(1, Math.max(0, fraction.value)) },
        { scale: withTiming(dragging.value ? 1 : 0.85, { duration: 110 }) },
      ],
    };
  });

  if (count < SCRUBBER_MIN_VERSES) return null;

  return (
    <View style={styles.host} pointerEvents="box-none" onLayout={onLayout}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bubble,
          { backgroundColor: colors.ink, borderColor: colors.line },
          bubbleStyle,
        ]}>
        <Text style={{ color: colors.bg, fontFamily: fonts.uiSemiBold, fontSize: 13 }}>
          {bubble ?? ''}
        </Text>
      </Animated.View>

      <GestureDetector gesture={pan}>
        <View
          style={styles.rail}
          accessibilityRole="adjustable"
          accessibilityLabel="Scrub through verses"
          accessibilityHint="Drag to move quickly through the chapter">
          <Animated.View style={[styles.thumb, thumbStyle]} />
        </View>
      </GestureDetector>
    </View>
  );
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    // Wide enough to host the bubble; `box-none` lets the list take touches
    // everywhere except the rail itself.
    width: RAIL_W + 56,
    alignItems: 'flex-end',
  },
  rail: {
    width: RAIL_W,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  thumb: {
    width: THUMB_W,
    height: THUMB_H,
    borderRadius: THUMB_W / 2,
  },
  bubble: {
    position: 'absolute',
    right: RAIL_W + 6,
    top: 0,
    minWidth: 40,
    height: THUMB_H,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.chip,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
