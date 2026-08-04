import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
} from 'expo-audio';
import { Mic, Square } from 'lucide-react-native';
import * as Sentry from '@sentry/react-native';

import { ActionSheet } from '@/src/components/ActionSheet';
import {
  LiveWavWriter,
  SERMON_STREAM,
} from '@/src/features/transcription/audioFiles';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';
import { userFacingError } from '@/src/utils/userFacingError';

type Props = {
  onSaved?: (uri: string, durationMs?: number) => void;
  /** When false, Record is disabled (e.g. unused clip already on the note). */
  canStart?: boolean;
};

type Notice = { title: string; message: string };

export function AudioRecorder({ onSaved, canStart = true }: Props) {
  const { colors } = useTheme();
  const writerRef = useRef<LiveWavWriter | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const startedAtRef = useRef(0);

  const { stream } = useAudioStream({
    sampleRate: SERMON_STREAM.sampleRate,
    channels: SERMON_STREAM.channels,
    encoding: SERMON_STREAM.encoding,
    onBuffer: (buffer) => {
      const writer = writerRef.current;
      if (!writer) return;
      writer.setSampleRate(buffer.sampleRate);
      // Copy — native may reuse the underlying buffer.
      const pcm = new Uint8Array(buffer.data.slice(0));
      writer.append(pcm);
    },
  });

  useEffect(() => {
    if (!isRecording) return;
    const id = setInterval(() => {
      setElapsedMs(Date.now() - startedAtRef.current);
    }, 250);
    return () => clearInterval(id);
  }, [isRecording]);

  const start = async () => {
    if (!canStart) {
      setNotice({
        title: 'Recording',
        message: 'Finish or delete the unused recording first.',
      });
      return;
    }
    try {
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        setNotice({
          title: 'Microphone',
          message: 'Permission is required to record sermon audio.',
        });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });

      writerRef.current?.cancel();
      writerRef.current = LiveWavWriter.create(
        SERMON_STREAM.sampleRate,
        SERMON_STREAM.channels
      );
      startedAtRef.current = Date.now();
      setElapsedMs(0);
      await stream.start();
      setIsRecording(true);
    } catch (e) {
      writerRef.current?.cancel();
      writerRef.current = null;
      Sentry.captureException(e);
      setNotice({
        title: 'Recording failed',
        message: userFacingError(e, 'Couldn’t start recording.'),
      });
    }
  };

  const stop = async () => {
    try {
      stream.stop();
      setIsRecording(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });

      const writer = writerRef.current;
      writerRef.current = null;
      if (!writer) return;

      if (writer.byteLength < 3200) {
        // < ~100ms of audio
        writer.cancel();
        setNotice({
          title: 'Recording',
          message: 'Recording was too short. Hold a bit longer, then stop.',
        });
        return;
      }

      const { uri, durationMs } = writer.finalize();
      onSaved?.(uri, durationMs || Math.round(Date.now() - startedAtRef.current));
    } catch (e) {
      writerRef.current?.cancel();
      writerRef.current = null;
      Sentry.captureException(e);
      setNotice({
        title: 'Recording failed',
        message: userFacingError(e, 'Couldn’t save the recording.'),
      });
    }
  };

  return (
    <>
      <View style={styles.row}>
        {isRecording ? (
          <Pressable onPress={() => void stop()} style={styles.btn}>
            <Square size={16} color={colors.accent} fill={colors.accent} />
            <Text style={{ color: colors.accent, fontFamily: fonts.uiMedium, marginLeft: 6 }}>
              Stop · {formatClock(elapsedMs)}
            </Text>
          </Pressable>
        ) : (
          <Pressable
            onPress={() => void start()}
            disabled={!canStart}
            style={[styles.btn, !canStart && { opacity: 0.35 }]}>
            <Mic size={16} color={colors.inkMuted} />
            <Text style={{ color: colors.inkMuted, fontFamily: fonts.uiMedium, marginLeft: 6 }}>
              Record
            </Text>
          </Pressable>
        )}
      </View>

      <ActionSheet
        visible={!!notice}
        onClose={() => setNotice(null)}
        title={notice?.title}
        message={notice?.message}
        actions={[{ label: 'Dismiss', onPress: () => {} }]}
      />
    </>
  );
}

function formatClock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[3],
    paddingHorizontal: space[5],
    paddingVertical: space[2],
  },
  btn: { flexDirection: 'row', alignItems: 'center' },
});
