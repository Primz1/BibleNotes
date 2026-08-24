import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Square } from 'lucide-react-native';

import { LiveDot } from '@/src/features/transcription/RecorderControls';
import {
  formatClock,
  isFinishing,
  useRecorderStore,
} from '@/src/features/transcription/recorderStore';
import { useTranscriptionStore } from '@/src/features/transcription/transcriptionStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, radius } from '@/src/theme/tokens';

type Props = {
  /** Bring the audio pane back into view. */
  onOpen: () => void;
};

/**
 * Persistent proof that the microphone is still on.
 *
 * A recording now outlives the audio pane, which means it can be running
 * while nothing on screen says so. This sits in the mode bar — visible from
 * every pane — and gives the two things you'd want in that moment: a way
 * back to the recorder, and a stop button that doesn't require finding it.
 */
export function RecordingPill({ onOpen }: Props) {
  const { colors } = useTheme();
  const status = useRecorderStore((s) => s.status);
  const elapsedMs = useRecorderStore((s) => s.elapsedMs);
  const controls = useRecorderStore((s) => s.controls);
  const transcribingId = useTranscriptionStore((s) => s.attachmentId);
  const progress = useTranscriptionStore((s) => s.progress);

  // Transcription can take minutes and used to be invisible outside the audio
  // pane, which is how a user could tap Transcribe on a clip already running.
  if (status === 'idle' && transcribingId) {
    const pct =
      progress?.phase === 'transcribing' || progress?.phase === 'downloading'
        ? ` ${progress.progress}%`
        : '';
    return (
      <View
        style={[styles.anchor, { justifyContent: 'center' }]}
        pointerEvents="box-none">
        <Pressable
          onPress={onOpen}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Transcribing${pct}. Open the audio pane.`}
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
            Transcribing{pct}
          </Text>
        </Pressable>
      </View>
    );
  }

  if (status === 'idle') return null;
  const paused = status === 'paused';
  const finishing = isFinishing(status);

  return (
    <View style={styles.anchor} pointerEvents="box-none">
      <View
        style={[styles.pill, { backgroundColor: colors.surfaceSunken, borderColor: colors.line }]}>
        <Pressable
          onPress={onOpen}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={
            paused
              ? `Recording paused at ${formatClock(elapsedMs)}. Open the audio pane.`
              : `Recording ${formatClock(elapsedMs)}. Open the audio pane.`
          }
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
});
