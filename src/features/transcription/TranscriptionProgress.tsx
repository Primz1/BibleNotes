import { StyleSheet, Text, View } from 'react-native';

import { InkSpinner } from '@/src/components/InkSpinner';
import type { TranscribeProgress } from '@/src/features/transcription/whisper';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

/** Map internal phases to short, non-technical copy. */
export function friendlyTranscribeLabel(progress: TranscribeProgress): string {
  switch (progress.phase) {
    case 'checking':
      return 'Preparing…';
    case 'downloading':
      return 'Downloading speech model…';
    case 'loading':
      return 'Getting ready…';
    case 'transcribing':
      return progress.progress > 0
        ? `Transcribing… ${Math.round(progress.progress)}%`
        : 'Transcribing…';
    case 'done':
      return 'Done';
    case 'error':
      return 'Something went wrong';
    default:
      return 'Working…';
  }
}

export function TranscriptionProgressBar({
  progress,
}: {
  message?: string;
  progress: TranscribeProgress | number;
}) {
  const { colors } = useTheme();
  const state: TranscribeProgress =
    typeof progress === 'number'
      ? { phase: 'transcribing', progress, message: 'Transcribing…' }
      : progress;
  const label = friendlyTranscribeLabel(state);
  const pct = Math.max(4, Math.min(100, state.progress || 4));

  return (
    <View style={styles.progressWrap}>
      <InkSpinner size={20} color={colors.accent} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, fontSize: 13 }}>
          {label}
        </Text>
        <View style={[styles.track, { backgroundColor: colors.line }]}>
          <View
            style={[
              styles.fill,
              {
                backgroundColor: colors.accent,
                width: `${pct}%`,
              },
            ]}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  progressWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space[5],
    paddingVertical: space[3],
  },
  track: {
    height: 3,
    borderRadius: 2,
    marginTop: 8,
    overflow: 'hidden',
  },
  fill: {
    height: 3,
    borderRadius: 2,
  },
});
