import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { Square } from 'lucide-react-native';

import { LiveDot } from '@/src/features/transcription/RecorderControls';
import {
  formatClock,
  isFinishing,
  useRecorderStore,
} from '@/src/features/transcription/recorderStore';
import { useTranscriptionStore } from '@/src/features/transcription/transcriptionStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

type Props = {
  /** Bring the audio pane back into view. */
  onOpen: () => void;
  /**
   * `bar` is the wide form used above the soft keyboard.
   *
   * While you type, the whole split — audio pane and mode bar with it —
   * folds away, so the pill that normally lives in that bar has nowhere to
   * sit. This form takes its place as a full-width strip directly above the
   * keys: same job, but it has room to say *why* it is there, since at that
   * moment nothing else on screen mentions the microphone.
   */
  variant?: 'pill' | 'bar';
};

/**
 * Persistent proof that the microphone is still on.
 *
 * A recording now outlives the audio pane, which means it can be running
 * while nothing on screen says so. This sits in the mode bar — visible from
 * every pane — and gives the two things you'd want in that moment: a way
 * back to the recorder, and a stop button that doesn't require finding it.
 */
export function RecordingPill({ onOpen, variant = 'pill' }: Props) {
  const { colors } = useTheme();
  const status = useRecorderStore((s) => s.status);
  const elapsedMs = useRecorderStore((s) => s.elapsedMs);
  const controls = useRecorderStore((s) => s.controls);
  const transcribingId = useTranscriptionStore((s) => s.attachmentId);
  const progress = useTranscriptionStore((s) => s.progress);

  const bar = variant === 'bar';
  // The bar form appears as the keyboard rises, so it fades and slides up
  // with it rather than snapping in over the keys.
  const enter = useSharedValue(bar ? 0 : 1);
  useEffect(() => {
    if (!bar) return;
    enter.value = withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) });
  }, [bar, enter]);
  const enterStyle = useAnimatedStyle(() => ({
    opacity: enter.value,
    transform: [{ translateY: (1 - enter.value) * 10 }],
  }));

  // Transcription can take minutes and used to be invisible outside the audio
  // pane, which is how a user could tap Transcribe on a clip already running.
  if (status === 'idle' && transcribingId) {
    const pct =
      progress?.phase === 'transcribing' || progress?.phase === 'downloading'
        ? ` ${progress.progress}%`
        : '';
    const label = `Transcribing${pct}`;

    if (bar) {
      return (
        <Animated.View
          style={[
            styles.bar,
            { backgroundColor: colors.surface, borderTopColor: colors.line },
            enterStyle,
          ]}>
          <Pressable
            onPress={onOpen}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`${label}. Open the audio pane.`}
            style={({ pressed }) => [styles.barBody, { opacity: pressed ? 0.7 : 1 }]}>
            <LiveDot active />
            <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 12 }}>
              {label}
            </Text>
          </Pressable>
        </Animated.View>
      );
    }

    return (
      <View style={[styles.anchor, { justifyContent: 'center' }]} pointerEvents="box-none">
        <Pressable
          onPress={onOpen}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`${label}. Open the audio pane.`}
          style={({ pressed }) => [
            styles.pill,
            {
              backgroundColor: colors.surfaceSunken,
              borderColor: colors.line,
              opacity: pressed ? 0.7 : 1,
            },
          ]}>
          <LiveDot active />
          <Text style={{ color: colors.ink, fontFamily: fonts.ui, fontSize: 11 }}>
            {label}
          </Text>
        </Pressable>
      </View>
    );
  }

  if (status === 'idle') return null;
  const paused = status === 'paused';
  const finishing = isFinishing(status);
  const openLabel = paused
    ? `Recording paused at ${formatClock(elapsedMs)}. Open the audio pane.`
    : `Recording ${formatClock(elapsedMs)}. Open the audio pane.`;

  if (bar) {
    const word = finishing ? 'Saving' : paused ? 'Paused' : 'Recording';
    return (
      <Animated.View
        style={[
          styles.bar,
          { backgroundColor: colors.surface, borderTopColor: colors.line },
          enterStyle,
        ]}>
        <Pressable
          onPress={onOpen}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          style={({ pressed }) => [styles.barBody, { opacity: pressed ? 0.7 : 1 }]}>
          <LiveDot active={!paused && !finishing} />
          <Text
            style={{
              color: paused || finishing ? colors.inkMuted : colors.accent,
              fontFamily: fonts.uiMedium,
              fontSize: 12,
            }}>
            {word}
          </Text>
          <Text style={{ color: colors.ink, fontFamily: fonts.mono, fontSize: 12 }}>
            {formatClock(elapsedMs)}
          </Text>
          <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12 }}>
            Tap to open
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void controls?.stop()}
          disabled={finishing}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityState={{ disabled: finishing }}
          accessibilityLabel="Stop recording and save"
          style={({ pressed }) => [
            styles.barStop,
            {
              borderColor: colors.line,
              backgroundColor: colors.surfaceSunken,
              opacity: finishing ? 0.35 : pressed ? 0.6 : 1,
            },
          ]}>
          <Square size={11} color={colors.accent} fill={colors.accent} />
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 12 }}>
            Stop
          </Text>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <View style={styles.anchor} pointerEvents="box-none">
      <View
        style={[styles.pill, { backgroundColor: colors.surfaceSunken, borderColor: colors.line }]}>
        <Pressable
          onPress={onOpen}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          style={({ pressed }) => [styles.body, { opacity: pressed ? 0.7 : 1 }]}>
          <LiveDot active={!paused && !finishing} />
          <Text style={{ color: colors.ink, fontFamily: fonts.mono, fontSize: 12 }}>
            {formatClock(elapsedMs)}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void controls?.stop()}
          disabled={finishing}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ disabled: finishing }}
          accessibilityLabel="Stop recording and save"
          style={({ pressed }) => [
            styles.stop,
            { opacity: finishing ? 0.35 : pressed ? 0.6 : 1 },
          ]}>
          <Square size={11} color={colors.accent} fill={colors.accent} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  /** Fills the mode bar's height so the pill can centre against it. */
  anchor: {
    position: 'absolute',
    left: 16,
    top: 0,
    bottom: 0,
    justifyContent: 'center',
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 9,
    paddingRight: 7,
    height: 28,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  body: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stop: { padding: 3 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space[5],
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  barBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
    paddingVertical: 4,
  },
  barStop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    height: 30,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
