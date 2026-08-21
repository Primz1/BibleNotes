import { useCallback, useRef, useState } from 'react';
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
const BUBBLE = 66;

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
      onJump(letter);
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
    lastLetter.current = null;
    live.value = reduceMotion ? 0 : withTiming(0, { duration: 260 });
    setBubbleLetter(null);
  }, [live, reduceMotion]);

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
      <Animated.View
        pointerEvents="none"
        style={[
          styles.bubble,
          { backgroundColor: colors.accent, shadowColor: colors.accent },
          bubbleStyle,
        ]}>
        <Text style={[styles.bubbleText, { color: colors.bg }]}>{bubbleLetter ?? ''}</Text>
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
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            { backgroundColor: colors.surface, borderColor: colors.line },
            pillStyle,
          ]}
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
function RailLetter({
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
}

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
  pill: {
    position: 'absolute',
    top: 6,
    bottom: 6,
    left: 4,
    right: 4,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
  },
  letter: {
    fontFamily: fonts.uiMedium,
    fontSize: 9.5,
    lineHeight: 11,
    textAlign: 'right',
    // Magnify away from the screen edge, the way a dock does. Without this the
    // letters would swell symmetrically and clip against the right margin.
    transformOrigin: 'right center',
  },
  bubble: {
    position: 'absolute',
    right: RAIL_WIDTH + 10,
    width: BUBBLE,
    height: BUBBLE,
    alignItems: 'center',
    justifyContent: 'center',
    // Teardrop: the square corner points back at the rail.
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 4,
    shadowOpacity: 0.45,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 8,
    zIndex: 36,
  },
  bubbleText: {
    fontFamily: fonts.uiMedium,
    fontSize: 29,
    letterSpacing: -0.5,
  },
});
