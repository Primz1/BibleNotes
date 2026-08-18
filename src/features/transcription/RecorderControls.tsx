import { useEffect } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Mic, Pause, Play, Square } from 'lucide-react-native';

import { levelToBarHeight } from '@/src/features/transcription/audioLevel';
import {
  formatClock,
  useRecorderStore,
  WAVEFORM_BARS,
} from '@/src/features/transcription/recorderStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius, space } from '@/src/theme/tokens';

const BAR_MIN_H = 3;
const BAR_MAX_H = 34;

type Props = {
  /** False when an untranscribed clip is already on the note. */
  canStart?: boolean;
};

/** Live waveform — newest sample on the right, so it reads like a tape moving past. */
function Waveform({ levels, muted }: { levels: number[]; muted: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={styles.waveform} accessibilityElementsHidden importantForAccessibility="no">
      {levels.map((level, i) => (
        <View
          key={i}
          style={[
            styles.bar,
            {
              height: levelToBarHeight(level, BAR_MIN_H, BAR_MAX_H),
              backgroundColor: muted ? colors.inkFaint : colors.accent,
              // Older samples recede, giving the row a direction.
              opacity: 0.35 + 0.65 * (i / WAVEFORM_BARS),
            },
          ]}
        />
      ))}
    </View>
  );
}

/** Slow breath on the status dot — the one cue that capture is still live. */
export function LiveDot({ active }: { active: boolean }) {
  const { colors } = useTheme();
  const pulse = useSharedValue(1);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!active || reduceMotion) {
      pulse.value = 1;
      return;
    }
    pulse.value = withRepeat(withTiming(0.3, { duration: 720 }), -1, true);
  }, [active, pulse, reduceMotion]);

  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View
      style={[styles.dot, { backgroundColor: active ? colors.accent : colors.inkFaint }, style]}
    />
  );
}

/**
 * Recording surface: waveform, clock, and pause / resume / stop.
 *
 * Owns no audio state. Everything here reads from `recorderStore` and calls
 * the controls the host published, which is what lets the same recording
 * survive a switch to the Bible pane.
 */
export function RecorderControls({ canStart = true }: Props) {
  const { colors } = useTheme();
  const status = useRecorderStore((s) => s.status);
  const elapsedMs = useRecorderStore((s) => s.elapsedMs);
  const levels = useRecorderStore((s) => s.levels);
  const controls = useRecorderStore((s) => s.controls);
  const setNotice = useRecorderStore((s) => s.setNotice);

  const idle = status === 'idle';
  const paused = status === 'paused';

  if (idle) {
    return (
      <View style={styles.idleRow}>
        <Pressable
          onPress={() => {
            if (!canStart) {
              setNotice({
                title: 'Recording',
                message: 'Finish or delete the unused recording first.',
              });
              return;
            }
            void controls?.start();
          }}
          disabled={!controls}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Start recording"
          style={({ pressed }) => [
            styles.idleBtn,
            { opacity: !canStart || !controls ? 0.35 : pressed ? 0.7 : 1 },
          ]}>
          <Mic size={16} color={colors.inkMuted} />
          <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, marginLeft: 6 }}>
            Record
          </Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.surfaceSunken, borderColor: colors.line },
      ]}
      accessibilityLabel={
        paused ? `Recording paused at ${formatClock(elapsedMs)}` : `Recording ${formatClock(elapsedMs)}`
      }>
      <View style={styles.cardHead}>
        <LiveDot active={!paused} />
        <Text
          style={{
            color: paused ? colors.inkMuted : colors.accent,
            fontFamily: fonts.uiMedium,
            fontSize: 12,
            letterSpacing: 0.4,
          }}>
          {paused ? 'Paused' : 'Recording'}
        </Text>
        <Text
          style={{
            marginLeft: 'auto',
            color: colors.ink,
            fontFamily: fonts.mono,
            fontSize: 13,
          }}>
          {formatClock(elapsedMs)}
        </Text>
      </View>

      <Waveform levels={levels} muted={paused} />

      <View style={styles.actions}>
        <Pressable
          onPress={() => (paused ? controls?.resume() : controls?.pause())}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel={paused ? 'Resume recording' : 'Pause recording'}
          style={({ pressed }) => [
            styles.actionBtn,
            { borderColor: colors.line, backgroundColor: colors.surface, opacity: pressed ? 0.7 : 1 },
          ]}>
          {paused ? (
            <Play size={15} color={colors.ink} fill={colors.ink} />
          ) : (
            <Pause size={15} color={colors.ink} fill={colors.ink} />
          )}
          <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 13 }}>
            {paused ? 'Resume' : 'Pause'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void controls?.stop()}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Stop recording and save"
          style={({ pressed }) => [
            styles.actionBtn,
            styles.stopBtn,
            { backgroundColor: colors.accent, opacity: pressed ? 0.8 : 1 },
          ]}>
          <Square size={13} color={colors.surface} fill={colors.surface} />
          <Text style={{ color: colors.surface, fontFamily: fonts.uiMedium, fontSize: 13 }}>
            Stop
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  idleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[5],
    paddingVertical: space[2],
  },
  idleBtn: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  card: {
    marginHorizontal: space[5],
    marginVertical: space[2],
    padding: space[3],
    borderRadius: radius.input,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space[2],
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  waveform: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: BAR_MAX_H,
    gap: 2,
  },
  bar: { flex: 1, borderRadius: 1.5, minWidth: 2 },
  actions: { flexDirection: 'row', gap: space[2] },
  actionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: radius.button,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stopBtn: { borderColor: 'transparent' },
});
