import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOut,
  LinearTransition,
  ReduceMotion,
} from 'react-native-reanimated';

import { useLiveDetectionStore } from '@/src/features/transcription/live/liveDetectionStore';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

/**
 * Medium-confidence references offered during a live recording.
 *
 * Tier meaning is unchanged from batch mode: high is written into the note,
 * medium is *offered* and never written unasked. This is that offer, happening
 * during the sermon rather than after it.
 *
 * **Not rendered inline in the note body, deliberately.** The spec asks for a
 * chip at the point of detection, but an unconfirmed suggestion cannot be a
 * block without a block type for it — and §7 forbids a live-mode-specific
 * schema change precisely so the feature stays strippable. So a pending offer
 * lives in session state and appears here, next to the recorder that produced
 * it; only confirming it writes anything to the document.
 *
 * Ignoring a chip costs nothing: the stop-time pass re-finds medium references
 * across the whole recording with the larger model, so anything dismissed here
 * comes back in the existing confirm strip, better.
 */
export function LiveVerseChips() {
  const { colors } = useTheme();
  const pending = useLiveDetectionStore((s) => s.pending);
  const confirm = useLiveDetectionStore((s) => s.confirm);
  const dismiss = useLiveDetectionStore((s) => s.dismiss);

  if (!pending.length) return null;

  return (
    <View style={styles.wrap}>
      <Text
        style={{
          color: colors.inkFaint,
          fontFamily: fonts.mono,
          fontSize: 10,
          letterSpacing: 0.8,
          marginBottom: space[2],
        }}>
        HEARD — TAP TO ADD
      </Text>

      {pending.map((ref, i) => (
        // A chip arrives while the preacher is still talking and you are
        // looking at the recorder, not at this list. Sliding it in — and
        // closing the gap when one leaves — means the row you were about to
        // tap never jumps out from under your thumb. `ReduceMotion.System`
        // hands the decision to the OS setting for anyone who has turned
        // animation off.
        <Animated.View
          key={ref.id}
          entering={FadeInDown.duration(220).reduceMotion(ReduceMotion.System)}
          exiting={FadeOut.duration(140).reduceMotion(ReduceMotion.System)}
          layout={LinearTransition.duration(200).reduceMotion(ReduceMotion.System)}
          style={[
            styles.row,
            {
              borderTopColor: colors.line,
              borderTopWidth: i === 0 ? 0 : StyleSheet.hairlineWidth,
            },
          ]}>
          <Pressable
            onPress={() => confirm(ref.id)}
            style={({ pressed }) => [styles.body, { opacity: pressed ? 0.6 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel={`Add ${ref.label} to the note`}>
            {/* Accent belongs to the reference — that part is Scripture. */}
            <Text
              style={{ color: colors.accent, fontFamily: fonts.uiSemiBold, fontSize: 14 }}>
              {ref.label}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                color: colors.inkMuted,
                fontFamily: fonts.reading,
                fontSize: 13,
                lineHeight: 18,
                marginTop: 2,
              }}>
              {ref.preview}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => dismiss(ref.id)}
            hitSlop={10}
            style={({ pressed }) => [styles.dismiss, { opacity: pressed ? 0.5 : 1 }]}
            accessibilityRole="button"
            accessibilityLabel={`Dismiss ${ref.label}`}>
            <Text style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 18 }}>
              ×
            </Text>
          </Pressable>
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Whitespace and hairlines only — no card, no fill, no tint. The batch-mode
  // strip this parallels uses a sunken card with an accent-tinted button, which
  // is the pattern the design rules call out as wrong; not repeating it here.
  wrap: {
    paddingHorizontal: space[5],
    paddingTop: space[3],
    paddingBottom: space[2],
  },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space[3],
    paddingVertical: 10,
  },
  body: { flex: 1, minWidth: 0 },
  dismiss: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
