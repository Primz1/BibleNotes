import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, Vibration, View, type GestureResponderEvent } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts } from '@/src/theme/tokens';

const LETTERS = [
  '#', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M',
  'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z',
] as const;

/** Touch column width. Letters sit against its right edge and grow leftward. */
const RAIL_WIDTH = 34;
const BUBBLE = 52;

/**
 * Fisheye shape.
 *
 * Sigma is measured in letter slots rather than pixels so the lens covers the
 * same number of letters on any screen height — a fixed pixel sigma is a tight
 * pinch on a tall phone and a flat smear on a short one.
 */
const SIGMA_SLOTS = 1.7;
const MAX_SCALE = 1.85;
const MAX_SHIFT = 14;
/**
 * Minimum gap between list jumps while dragging. The lens is recomputed every
 * frame regardless; this only limits how often the list itself is asked to
 * scroll, which is the expensive half.
 */
const JUMP_INTERVAL_MS = 90;

type Props = {
  /** Letters that have at least one heading in the list. */
  available: ReadonlySet<string>;
  onJump: (letter: string) => void;
};

/**
 * Contacts-style A–Z rail with a fisheye lens.
 *
 * The letters track the finger **1:1 with no spring**, which is the whole
 * feel of the thing. An earlier version eased each letter toward its target
 * and lifted only the two nearest neighbours; it lagged the thumb and grew in
 * visible steps. A Gaussian over pixel distance, recomputed every frame, is
 * what makes this read as a lens rather than a column of buttons.
 *
 * Easing is reserved for the two real state changes: the backing pill fading
 * in under the finger, and the whole lens relaxing on release.
 */
export function AlphabetRail({ available, onJump }: Props) {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const lastLetter = useRef<string | null>(null);
  const pendingJump = useRef<string | null>(null);
  const lastJumpAt = useRef(0);
  const jumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [bubbleLetter, setBubbleLetter] = useState<string | null>(null);

  // Shared values only — the lens runs entirely on the UI thread.
  const railH = useSharedValue(0);
  const touchY = useSharedValue(0);
  /** 0 at rest, 1 while a finger is down. Scales the entire lens. */
  const live = useSharedValue(0);
  /** Slot the bubble is pinned to, so it snaps to letters rather than raw finger Y. */
  const bubbleIndex = useSharedValue(0);

  const scrubAt = useCallback(
    (y: number) => {
      const h = railH.value;
      if (h <= 0) return;
      const clamped = Math.max(0, Math.min(h - 1, y));
      const index = Math.min(LETTERS.length - 1, Math.floor((clamped / h) * LETTERS.length));
      const letter = LETTERS[index];

      touchY.value = clamped;
      bubbleIndex.value = index;

      // Lens and bubble keep following across dimmed letters; only the jump is
      // withheld. Freezing everything over an empty run reads as a broken rail.
      if (!available.has(letter) || lastLetter.current === letter) return;
      lastLetter.current = letter;
      setBubbleLetter(letter);
      if (!reduceMotion) Vibration.vibrate(6);

      // Coalesce the scrolls. A fast swipe crosses 27 letters, and each jump is
      // a scrollToIndex over a list of 14,000 rows -- doing all of them is what
      // made the drag stutter. The lens still tracks every frame; only the list
      // is rate-limited, and the trailing call guarantees the letter under the
      // finger is always where we end up.
      pendingJump.current = letter;
      const now = Date.now();
      const since = now - lastJumpAt.current;
      if (since >= JUMP_INTERVAL_MS) {
        lastJumpAt.current = now;
        onJump(letter);
        return;
      }
      if (jumpTimer.current != null) return;
      jumpTimer.current = setTimeout(() => {
        jumpTimer.current = null;
        lastJumpAt.current = Date.now();
        if (pendingJump.current) onJump(pendingJump.current);
      }, JUMP_INTERVAL_MS - since);
    },
    [available, onJump, railH, touchY, bubbleIndex, reduceMotion]
  );

  const onGrant = useCallback(
    (e: GestureResponderEvent) => {
      lastLetter.current = null;
      live.value = reduceMotion ? 1 : withTiming(1, { duration: 140 });
      scrubAt(e.nativeEvent.locationY);
    },
    [scrubAt, live, reduceMotion]
  );

  const onMove = useCallback(
    (e: GestureResponderEvent) => scrubAt(e.nativeEvent.locationY),
    [scrubAt]
  );

  const onRelease = useCallback(() => {
    // Land on whatever the finger last chose, even if the throttle swallowed it.
    if (jumpTimer.current != null) {
      clearTimeout(jumpTimer.current);
      jumpTimer.current = null;
      if (pendingJump.current) onJump(pendingJump.current);
    }
    pendingJump.current = null;
    lastLetter.current = null;
    live.value = reduceMotion ? 0 : withTiming(0, { duration: 260 });
    setBubbleLetter(null);
  }, [live, reduceMotion]);

  // A drag interrupted by navigation would otherwise leave a timer holding a
  // stale onJump, firing a scroll into a list that has moved on.
  useEffect(
    () => () => {
      if (jumpTimer.current != null) clearTimeout(jumpTimer.current);
    },
    []
  );

  const pillStyle = useAnimatedStyle(() => ({
    opacity: live.value,
    transform: [{ scaleX: 0.4 + live.value * 0.6 }],
  }));

  const bubbleStyle = useAnimatedStyle(() => {
    const slot = railH.value / LETTERS.length;
    const center = slot * (bubbleIndex.value + 0.5);
    return {
      opacity: live.value,
      top: center - BUBBLE / 2,
      transform: [{ scale: 0.55 + live.value * 0.45 }, { translateX: (1 - live.value) * 14 }],
    };
  });

  return (
    <View style={styles.wrap} pointerEvents="box-none">
      {/* The indicator is a letterform, not a container. A filled accent tile
          covered the verse list and broke the rule that accent belongs to
          Scripture, never to chrome. The disc behind it is paper, not accent —
          just enough to lift the glyph off the text it passes over. */}
      <Animated.View pointerEvents="none" style={[styles.callout, bubbleStyle]}>
        <View style={[styles.calloutDisc, { backgroundColor: colors.bg, borderColor: colors.line }]} />
        <Text style={[styles.calloutText, { color: colors.accent }]}>{bubbleLetter ?? ''}</Text>
      </Animated.View>

      <View
        style={styles.column}
        onLayout={(e) => {
          railH.value = e.nativeEvent.layout.height;
        }}
        accessibilityRole="adjustable"
        accessibilityLabel="Jump to letter"
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={onGrant}
        onResponderMove={onMove}
        onResponderRelease={onRelease}
        onResponderTerminate={onRelease}>
        {/* A hairline that fades in under the finger. The previous white pill
            read as a floating panel parked over the list. */}
        <Animated.View
          pointerEvents="none"
          style={[styles.hairline, { backgroundColor: colors.line }, pillStyle]}
        />
        {LETTERS.map((letter, i) => (
          <RailLetter
            key={letter}
            letter={letter}
            index={i}
            enabled={available.has(letter)}
            railH={railH}
            touchY={touchY}
            live={live}
          />
        ))}
      </View>
    </View>
  );
}

type SV = { value: number };

/**
 * One letter of the lens.
 *
 * Its centre comes from the index and the measured rail height rather than its
 * own layout: the letters are evenly distributed, so the arithmetic is exact
 * and costs no measurement pass.
 */
/**
 * Memoised deliberately. The parent sets React state on every letter change to
 * drive the callout glyph, and without this each of those re-rendered all 27
 * letters and rebuilt their animated styles mid-drag -- which is exactly what
 * the shake was. Every prop here is stable: the shared values are the same
 * objects for the component's life.
 */
const RailLetter = memo(function RailLetter({
  letter,
  index,
  enabled,
  railH,
  touchY,
  live,
}: {
  letter: string;
  index: number;
  enabled: boolean;
  railH: SV;
  touchY: SV;
  live: SV;
}) {
  const { colors } = useTheme();

  // Runs on the UI thread. Only worklets and captured plain values are legal
  // here — calling a JS helper from this body throws at runtime.
  const style = useAnimatedStyle(() => {
    const slot = railH.value / LETTERS.length;
    if (slot <= 0) {
      return { opacity: enabled ? 1 : 0.3, transform: [{ scale: 1 }, { translateX: 0 }] };
    }
    const center = slot * (index + 0.5);
    const sigma = slot * SIGMA_SLOTS;
    const d = center - touchY.value;
    const f = live.value * Math.exp(-(d * d) / (2 * sigma * sigma));
    return {
      opacity: enabled ? 0.72 + 0.28 * f : 0.26 + 0.14 * f,
      transform: [{ scale: 1 + (MAX_SCALE - 1) * f }, { translateX: -MAX_SHIFT * f }],
    };
  });

  return (
    <Animated.Text
      accessibilityRole="text"
      accessibilityLabel={enabled ? letter : `${letter}, empty`}
      style={[styles.letter, { color: enabled ? colors.accent : colors.inkFaint }, style]}>
      {letter}
    </Animated.Text>
  );
});

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    right: 0,
    top: 14,
    bottom: 26,
    width: RAIL_WIDTH,
    zIndex: 35,
  },
  column: {
    flex: 1,
    width: RAIL_WIDTH,
    justifyContent: 'space-around',
    alignItems: 'flex-end',
    paddingRight: 6,
  },
  hairline: {
    position: 'absolute',
    top: 10,
    bottom: 10,
    right: 2,
    width: StyleSheet.hairlineWidth,
  },
  letter: {
    fontFamily: fonts.uiMedium,
    fontSize: 10.5,
    lineHeight: 12,
    textAlign: 'right',
    // Magnify away from the screen edge, the way a dock does. Without this the
    // letters would swell symmetrically and clip against the right margin.
    transformOrigin: 'right center',
  },
  callout: {
    position: 'absolute',
    right: RAIL_WIDTH + 6,
    width: BUBBLE,
    height: BUBBLE,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 36,
  },
  calloutDisc: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: BUBBLE / 2,
    borderWidth: StyleSheet.hairlineWidth,
    opacity: 0.94,
  },
  calloutText: {
    // Literata: the same face the verses use, so the indicator reads as part of
    // the page rather than as an operating-system control.
    fontFamily: fonts.reading,
    fontSize: 28,
    lineHeight: 34,
    textAlign: 'center',
  },
});
