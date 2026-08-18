import { useCallback, useEffect, useRef } from 'react';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioStream,
} from 'expo-audio';
import * as Sentry from '@sentry/react-native';

import { ActionSheet } from '@/src/components/ActionSheet';
import { peakLevel } from '@/src/features/transcription/audioLevel';
import {
  LEVEL_INTERVAL_MS,
  useRecorderStore,
  type RecorderStatus,
} from '@/src/features/transcription/recorderStore';
import { saveRecordingToNote } from '@/src/features/transcription/saveRecording';
import { LiveWavWriter, SERMON_STREAM } from '@/src/features/transcription/audioFiles';
import { userFacingError } from '@/src/utils/userFacingError';

/** Below roughly 100 ms of audio there is nothing worth keeping. */
const MIN_USEFUL_BYTES = 3200;

type Props = {
  /** Note the capture belongs to. */
  noteId: string;
};

/**
 * The microphone, mounted once per note screen and never inside the split.
 *
 * Renders nothing. It exists purely so the audio stream and the WAV writer
 * outlive any particular pane: switching the bottom pane to Bible unmounts
 * `SermonAudioPanel`, and before this existed that killed the recording.
 *
 * Pause is implemented by dropping buffers rather than stopping the stream —
 * `expo-audio` has no native pause, and stopping would finalise the capture.
 * Holding the stream open costs a little battery and yields a seamless
 * resume with no gap or click in the WAV.
 */
export function RecorderHost({ noteId }: Props) {
  const setControls = useRecorderStore((s) => s.setControls);
  const beginSession = useRecorderStore((s) => s.beginSession);
  const setStatus = useRecorderStore((s) => s.setStatus);
  const setElapsed = useRecorderStore((s) => s.setElapsed);
  const pushLevel = useRecorderStore((s) => s.pushLevel);
  const endSession = useRecorderStore((s) => s.endSession);
  const setNotice = useRecorderStore((s) => s.setNotice);
  const setPending = useRecorderStore((s) => s.setPending);

  const writerRef = useRef<LiveWavWriter | null>(null);
  /** Mirrors store status for the buffer callback, which must not re-subscribe. */
  const statusRef = useRef<RecorderStatus>('idle');
  /** Milliseconds banked from segments before the current one. */
  const bankedMsRef = useRef(0);
  const segmentStartRef = useRef(0);
  const lastLevelAtRef = useRef(0);
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;

  const { stream } = useAudioStream({
    sampleRate: SERMON_STREAM.sampleRate,
    channels: SERMON_STREAM.channels,
    encoding: SERMON_STREAM.encoding,
    onBuffer: (buffer) => {
      // Paused: keep the stream alive but let the audio go by.
      if (statusRef.current !== 'recording') return;
      const writer = writerRef.current;
      if (!writer) return;

      writer.setSampleRate(buffer.sampleRate);
      // Copy — native may reuse the underlying buffer.
      const pcm = new Uint8Array(buffer.data.slice(0));
      writer.append(pcm);

      const now = Date.now();
      if (now - lastLevelAtRef.current >= LEVEL_INTERVAL_MS) {
        lastLevelAtRef.current = now;
        pushLevel(peakLevel(buffer.data));
      }
    },
  });

  /** Single source of truth for the clock, so pause and resume stay honest. */
  const currentElapsed = useCallback(() => {
    const live =
      statusRef.current === 'recording' ? Date.now() - segmentStartRef.current : 0;
    return bankedMsRef.current + live;
  }, []);

  const resetCapture = useCallback(() => {
    statusRef.current = 'idle';
    bankedMsRef.current = 0;
    segmentStartRef.current = 0;
    writerRef.current = null;
  }, []);

  const start = useCallback(async () => {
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
      bankedMsRef.current = 0;
      segmentStartRef.current = Date.now();
      lastLevelAtRef.current = 0;
      statusRef.current = 'recording';
      await stream.start();
      beginSession(noteIdRef.current);
    } catch (e) {
      writerRef.current?.cancel();
      resetCapture();
      endSession();
      Sentry.captureException(e);
      setNotice({
        title: 'Recording failed',
        message: userFacingError(e, 'Couldn’t start recording.'),
      });
    }
  }, [beginSession, endSession, resetCapture, setNotice, stream]);

  const pause = useCallback(() => {
    if (statusRef.current !== 'recording') return;
    bankedMsRef.current += Date.now() - segmentStartRef.current;
    statusRef.current = 'paused';
    setStatus('paused');
    setElapsed(bankedMsRef.current);
  }, [setElapsed, setStatus]);

  const resume = useCallback(() => {
    if (statusRef.current !== 'paused') return;
    segmentStartRef.current = Date.now();
    statusRef.current = 'recording';
    setStatus('recording');
  }, [setStatus]);

  const stop = useCallback(async () => {
    if (statusRef.current === 'idle') return;
    const totalMs = currentElapsed();
    const writer = writerRef.current;
    const owner = noteIdRef.current;
    resetCapture();
    endSession();

    try {
      stream.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch (e) {
      Sentry.captureException(e);
    }

    if (!writer) return;

    try {
      if (writer.byteLength < MIN_USEFUL_BYTES) {
        writer.cancel();
        setNotice({
          title: 'Recording',
          message: 'That was too short to keep. Hold a little longer before stopping.',
        });
        return;
      }
      const { uri, durationMs } = writer.finalize();
      const saved = await saveRecordingToNote(owner, uri, durationMs || totalMs);
      setPending(saved);
    } catch (e) {
      writer.cancel();
      Sentry.captureException(e);
      setNotice({
        title: 'Recording failed',
        message: userFacingError(e, 'Couldn’t save the recording.'),
      });
    }
  }, [currentElapsed, endSession, resetCapture, setNotice, setPending, stream]);

  // Publish the controls so any pane — or the mini indicator in the mode bar —
  // can drive the mic without owning it.
  useEffect(() => {
    setControls({ start, pause, resume, stop });
    return () => setControls(null);
  }, [pause, resume, setControls, start, stop]);

  // Tick the visible clock. Only runs while a capture is live.
  const status = useRecorderStore((s) => s.status);
  useEffect(() => {
    if (status !== 'recording') return;
    const id = setInterval(() => setElapsed(currentElapsed()), 250);
    return () => clearInterval(id);
  }, [status, currentElapsed, setElapsed]);

  // Leaving the note mid-recording must not lose the audio. `finalize()` writes
  // the WAV header synchronously, so the file on disk is complete before this
  // frame ends; only the database row is finished asynchronously.
  useEffect(() => {
    return () => {
      if (statusRef.current === 'idle') return;
      const writer = writerRef.current;
      const owner = noteIdRef.current;
      const totalMs = currentElapsed();
      resetCapture();
      try {
        stream.stop();
      } catch {
        // stream may already be torn down
      }
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(
        () => {}
      );
      if (!writer) return;
      if (writer.byteLength < MIN_USEFUL_BYTES) {
        writer.cancel();
        return;
      }
      try {
        const { uri, durationMs } = writer.finalize();
        void saveRecordingToNote(owner, uri, durationMs || totalMs).catch((e) => {
          Sentry.captureException(e);
        });
      } catch (e) {
        Sentry.captureException(e);
      }
    };
    // Intentionally mount/unmount only — re-running this teardown on every
    // `stream` identity change would stop a healthy in-flight recording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The notice lives here rather than in the audio pane so a failure that
  // happens while the split is showing Bible still reaches the user.
  return <RecorderNotice />;
}

function RecorderNotice() {
  const notice = useRecorderStore((s) => s.notice);
  const setNotice = useRecorderStore((s) => s.setNotice);
  return (
    <ActionSheet
      visible={!!notice}
      onClose={() => setNotice(null)}
      title={notice?.title}
      message={notice?.message}
      actions={[{ label: 'Dismiss', onPress: () => {} }]}
    />
  );
}
