import { useEffect, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Pause, Square } from 'lucide-react-native';

import { levelToBarHeight } from '@/src/features/transcription/audioLevel';
import {
  formatClock,
  isFinishing,
  useRecorderStore,
  WAVEFORM_BARS,
} from '@/src/features/transcription/recorderStore';
import { useLiveDetectionStore } from '@/src/features/transcription/live/liveDetectionStore';
import { SERMON_STREAM } from '@/src/features/transcription/audioFiles';
import { RECORDINGS_SCRATCH_CAP_BYTES } from '@/src/lib/storage/cacheManifest';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

/**
 * Docked recorder strip.
 *
 * **The height is fixed on purpose.** The card used to size itself to its
 * content, so when the split left the audio pane short — or the keyboard came
 * up — the button row was the part that got pushed out of view, and Pause and
 * Stop ended up sliced in half by the mode bar. Now the card is a fixed box
 * and the *waveform* absorbs every difference: the buttons sit at the bottom
 * of that box in every state, at every size.
 */
const CARD_H = 190;
/**
 * Floor for the card: header, meta line, buttons and padding, with nothing
 * left for the waveform. Reached when the keyboard is up and the split has
 * left the pane barely taller than the controls themselves — at which point
 * showing Pause and Stop matters and showing a waveform does not.
 */
const CARD_MIN_H = 128;
const TRAY_PAD = 12;
const BAR_MIN_H = 2;
const BAR_MAX_H = 40;
const BTN_H = 48;

/** Bytes a second of capture costs: 16 kHz mono 16-bit PCM. */
const BYTES_PER_SECOND = SERMON_STREAM.sampleRate * SERMON_STREAM.channels * 2;

/** Whole minutes of recording the scratch cap allows. */
const BUDGET_MINUTES = Math.floor(RECORDINGS_SCRATCH_CAP_BYTES / BYTES_PER_SECOND / 60);

type Props = {
  /** Note this pane records against — passed through to the shared host. */
  noteId: string;
  /** False when an untranscribed clip is already on the note. */
  canStart?: boolean;
};

/**
 * Live waveform — newest sample on the right, so it reads like tape moving
 * past. Bars are hairlines rather than blocks; at 88 of them the row reads as
 * a signal instead of a bar chart.
 */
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
              opacity: muted ? 0.5 : 0.3 + 0.7 * (i / WAVEFORM_BARS),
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
    pulse.value = withRepeat(withTiming(0.25, { duration: 700 }), -1, true);
  }, [active, pulse, reduceMotion]);

  const style = useAnimatedStyle(() => ({ opacity: pulse.value }));

  return (
    <Animated.View
      style={[styles.dot, { backgroundColor: active ? colors.accent : colors.inkFaint }, style]}
    />
  );
}

/** Small mono caption. Both ends of the meta line use it. */
function Meta({ text, faint }: { text: string; faint?: boolean }) {
  const { colors } = useTheme();
  if (!text) return <View />;
  return (
    <Text
      numberOfLines={1}
      style={{
        color: faint ? colors.inkFaint : colors.inkMuted,
        fontFamily: fonts.mono,
        fontSize: 10,
        letterSpacing: 0.8,
      }}>
      {text}
    </Text>
  );
}

/**
 * Recording surface: status, waveform, and the two controls for the state
 * you're in.
 *
 * Owns no audio state. Everything here reads from `recorderStore` and calls
 * the controls the host published, which is what lets the same recording
 * survive a switch to the Bible pane.
 */
export function RecorderControls({ noteId, canStart = true }: Props) {
  const { colors } = useTheme();
  const status = useRecorderStore((s) => s.status);
  const elapsedMs = useRecorderStore((s) => s.elapsedMs);
  const levels = useRecorderStore((s) => s.levels);
  const controls = useRecorderStore((s) => s.controls);
  const setNotice = useRecorderStore((s) => s.setNotice);
  const liveActive = useLiveDetectionStore((s) => s.active);
  const liveInserted = useLiveDetectionStore((s) => s.inserted);

  const idle = status === 'idle';
  const paused = status === 'paused';
  // The capture is already over and being written out. Keep the card on screen
  // so the stop doesn't feel like a crash, but let nothing be pressed.
  const finishing = isFinishing(status);
  const recording = !idle && !paused && !finishing;

  const minutesLeft = Math.max(0, BUDGET_MINUTES - Math.floor(elapsedMs / 60_000));

  const title = finishing ? 'Saving…' : paused ? 'Paused' : recording ? 'Recording' : 'Ready to record';
  const titleColor = recording ? colors.accent : finishing ? colors.inkMuted : colors.inkMuted;

  const hint = finishing
    ? 'WRITING AUDIO'
    : paused
      ? 'TAP RESUME TO CONTINUE'
      : recording
        ? // The live detector earns the line while it is running; otherwise say
          // where the audio is going, which is the thing people actually ask.
          liveActive
          ? `FINDING VERSES · ${liveInserted}`
          : 'SAVING TO THIS NOTE'
        : 'MIC · PHONE';

  const rightMeta = idle
    ? `UP TO ${BUDGET_MINUTES} MIN`
    : finishing
      ? ''
      : `${minutesLeft} MIN LEFT`;

  const startRecording = () => {
    if (!canStart) {
      setNotice({
        title: 'Recording',
        message: 'Finish or delete the unused recording first.',
      });
      return;
    }
    void controls?.start(noteId);
  };

  return (
    <View style={[styles.tray, { backgroundColor: colors.surfaceSunken }]}>
      <View
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.line }]}
        accessibilityLabel={
          idle
            ? 'Ready to record'
            : paused
              ? `Recording paused at ${formatClock(elapsedMs)}`
              : `Recording ${formatClock(elapsedMs)}`
        }>
        <View style={styles.head}>
          <LiveDot active={recording} />
          <Text
            style={{
              color: titleColor,
              fontFamily: fonts.uiSemiBold,
              fontSize: 13,
              letterSpacing: 0.2,
            }}>
            {title}
          </Text>
          <Text
            style={{
              marginLeft: 'auto',
              color: colors.ink,
              fontFamily: fonts.mono,
              fontSize: 14,
            }}>
            {formatClock(elapsedMs)}
          </Text>
        </View>

        <Waveform levels={levels} muted={idle || paused || finishing} />

        <View style={styles.metaRow}>
          <Meta text={hint} />
          <Meta text={rightMeta} faint />
        </View>

        <View style={styles.actions}>
          {idle ? (
            <PrimaryButton
              label="Start recording"
              icon={<View style={[styles.recDot, { backgroundColor: colors.surface }]} />}
              disabled={!controls}
              dimmed={!canStart || !controls}
              onPress={startRecording}
              accessibilityLabel="Start recording"
            />
          ) : (
            <>
              <SecondaryButton
                label={paused ? 'Resume' : 'Pause'}
                icon={
                  paused ? (
                    <View style={[styles.recDot, { backgroundColor: colors.accent }]} />
                  ) : (
                    <Pause size={15} color={colors.ink} fill={colors.ink} />
                  )
                }
                disabled={finishing}
                onPress={() => (paused ? controls?.resume() : controls?.pause())}
                accessibilityLabel={paused ? 'Resume recording' : 'Pause recording'}
              />
              <PrimaryButton
                label="Stop & save"
                icon={<Square size={11} color={colors.surface} fill={colors.surface} />}
                disabled={finishing}
                dimmed={finishing}
                onPress={() => void controls?.stop()}
                accessibilityLabel="Stop recording and save"
              />
            </>
          )}
        </View>
      </View>
    </View>
  );
}

/** Filled, accent. The action that commits something. */
function PrimaryButton({
  label,
  icon,
  onPress,
  disabled,
  dimmed,
  accessibilityLabel,
}: {
  label: string;
  icon: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  dimmed?: boolean;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.btn,
        { backgroundColor: colors.accent, opacity: dimmed ? 0.35 : pressed ? 0.82 : 1 },
      ]}>
      {icon}
      <Text style={{ color: colors.surface, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Outlined. The reversible one. */
function SecondaryButton({
  label,
  icon,
  onPress,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  icon: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  accessibilityLabel: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityLabel={accessibilityLabel}
      style={({ pressed }) => [
        styles.btn,
        styles.btnOutline,
        { borderColor: colors.line, opacity: disabled ? 0.35 : pressed ? 0.7 : 1 },
      ]}>
      {icon}
      <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 15 }}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // Docked, not scrolled. A definite flex-basis with room to shrink is what
  // lets the strip give ground when the keyboard steals the pane's height,
  // instead of overflowing and hiding its own controls behind the mode bar.
  tray: {
    marginHorizontal: space[4],
    marginVertical: space[2],
    padding: TRAY_PAD,
    borderRadius: 26,
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: CARD_H + TRAY_PAD * 2,
    minHeight: CARD_MIN_H + TRAY_PAD * 2,
    maxHeight: CARD_H + TRAY_PAD * 2,
  },
  card: {
    flex: 1,
    minHeight: CARD_MIN_H,
    borderRadius: 20,
    padding: 16,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'column',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  // The flexible row. Everything else in the card is a fixed height, so this
  // is what shrinks — never the buttons.
  waveform: {
    flex: 1,
    minHeight: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden',
  },
  bar: { width: 1.5, borderRadius: 1 },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  actions: { flexDirection: 'row', gap: 10 },
  btn: {
    flex: 1,
    height: BTN_H,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
  },
  btnOutline: { borderWidth: 1.5 },
  recDot: { width: 11, height: 11, borderRadius: 6 },
});
