import { useEffect } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { useTheme } from '@/src/theme/ThemeProvider';
import { radius, space } from '@/src/theme/tokens';

/**
 * Loading placeholders shaped like the content they stand in for, so nothing
 * jumps when real data lands. A slow opacity pulse (Reanimated, UI thread)
 * reads as "working" without the spinner's sense of being blocked — the pad
 * already looks like the note you're about to see.
 *
 * Honours the OS "reduce motion" setting: the shapes still show, they just
 * hold steady instead of pulsing.
 */

const PULSE_MS = 900;

function usePulse() {
  const progress = useSharedValue(1);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (reduceMotion) {
      progress.value = 1;
      return;
    }
    progress.value = withRepeat(
      withTiming(0.45, { duration: PULSE_MS, easing: Easing.inOut(Easing.quad) }),
      -1,
      true
    );
  }, [progress, reduceMotion]);

  return useAnimatedStyle(() => ({ opacity: progress.value }));
}

type SkeletonProps = {
  width?: ViewStyle['width'];
  height?: number;
  radius?: number;
  style?: ViewStyle;
};

/** One placeholder block. */
export function Skeleton({ width = '100%', height = 12, radius: r = 6, style }: SkeletonProps) {
  const { colors } = useTheme();
  const pulse = usePulse();

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        { width, height, borderRadius: r, backgroundColor: colors.surfaceSunken },
        style,
        pulse,
      ]}
    />
  );
}

/** A note row: title, meta line, and an occasional reference chip. */
function NoteRowSkeleton({ withChip }: { withChip?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.noteRow, { borderBottomColor: colors.line }]}>
      <Skeleton width="62%" height={16} />
      <View style={styles.metaRow}>
        {withChip ? <Skeleton width={64} height={14} radius={radius.chip - 4} /> : null}
        <Skeleton width={104} height={12} />
      </View>
    </View>
  );
}

/**
 * Notes list placeholder. Varied widths on purpose — a column of identical
 * bars reads as a broken screen rather than as loading content.
 */
export function NotesListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <View accessibilityLabel="Loading notes" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <NoteRowSkeleton key={i} withChip={i % 3 === 0} />
      ))}
    </View>
  );
}

/** Verse-shaped placeholder for the reader and search results. */
export function VerseListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <View accessibilityLabel="Loading verses" accessibilityRole="progressbar">
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={styles.verseRow}>
          <Skeleton width={72} height={13} />
          <Skeleton width="100%" height={14} style={styles.verseLine} />
          <Skeleton width={i % 2 === 0 ? '84%' : '68%'} height={14} style={styles.verseLine} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  noteRow: {
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: space[2],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  verseRow: {
    paddingVertical: 12,
    gap: 6,
  },
  verseLine: {
    marginTop: 2,
  },
});
