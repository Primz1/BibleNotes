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

/**
 * The microphone, mounted exactly once for the whole app.
 *
 * Renders nothing. It exists purely so the audio stream and the WAV writer
 * outlive any particular pane or screen: switching the bottom pane to Bible
 * unmounts `SermonAudioPanel`, and before this existed that killed the
 * recording.
 *
 * It lives at the root rather than inside `note/[id]` because Expo Router
 * mounts a fresh screen every time you navigate back to a note. A second host
 * meant a second `useAudioStream` publishing its controls over the live one:
 * pause and stop then dispatched to a host that had never started anything and
 * returned early, the clock read that host's empty timers and sat at 0:00, and
 * the original capture kept feeding the waveform from behind. One host for the
 * process removes the whole class of bug — and with it the unmount teardown
 * firing on ordinary navigation, which used to end and save the recording just
 * because you stepped out of the note.
 *
 * Pause is implemented by dropping buffers rather than stopping the stream —
 * `expo-audio` has no native pause, and stopping would finalise the capture.
 * Holding the stream open costs a little battery and yields a seamless
 * resume with no gap or click in the WAV.
 */
export function RecorderHost() {
  const registerControls = useRecorderStore((s) => s.registerControls);
  const releaseControls = useRecorderStore((s) => s.releaseControls);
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
  /** Owner of the in-flight capture, claimed by `start` and held until it ends. */
  const noteIdRef = useRef<string | null>(null);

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
    noteIdRef.current = null;
  }, []);

  const start = useCallback(async (noteId: string) => {
    // Read the store rather than the local ref: the ref only knows about this
    // host, and the point of the guard is to refuse when *anything* is live.
    if (useRecorderStore.getState().status !== 'idle') return;
    try {
      noteIdRef.current = noteId;
      const { granted } = await requestRecordingPermissionsAsync();
      if (!granted) {
        noteIdRef.current = null;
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
      beginSession(noteId);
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
    // Hold the session open through the finish rather than dropping straight to
    // idle. The UI needs a state to show "Working…" against, and the buttons
    // need one to stay disabled against while there is nothing left to drive.
    setStatus('stopping');

    try {
      stream.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
    } catch (e) {
      Sentry.captureException(e);
    }

    if (!writer || !owner) {
      endSession();
      return;
    }

    try {
      if (writer.byteLength < MIN_USEFUL_BYTES) {
        writer.cancel();
        setNotice({
          title: 'Recording',
          message: 'That was too short to keep. Hold a little longer before stopping.',
        });
        return;
      }
      setStatus('saving');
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
    } finally {
      // Whatever happened above, the capture is over — never strand the UI in
      // `stopping`/`saving` with no way back to a usable Record button.
      endSession();
    }
  }, [currentElapsed, endSession, resetCapture, setNotice, setPending, setStatus, stream]);

  // Publish the controls so any pane — or the mini indicator in the mode bar —
  // can drive the mic without owning it. Registration is ownership-aware in the
  // store, and release only clears the slot if this exact handle still holds
  // it, so a re-register mid-session can never orphan a live capture.
  useEffect(() => {
    const controls = { start, pause, resume, stop };
    registerControls(controls);
    return () => releaseControls(controls);
  }, [pause, registerControls, releaseControls, resume, start, stop]);

  // Tick the visible clock. Only runs while a capture is live.
  const status = useRecorderStore((s) => s.status);
  useEffect(() => {
    if (status !== 'recording') return;
    const id = setInterval(() => setElapsed(currentElapsed()), 250);
    return () => clearInterval(id);
  }, [status, currentElapsed, setElapsed]);

  // Last-ditch salvage for the app itself going away mid-recording. At the root
  // this no longer fires on navigation — leaving a note keeps the capture
  // running — so it only runs on a genuine teardown. `finalize()` writes the
  // WAV header synchronously, so the file on disk is complete before this frame
  // ends; only the database row is finished asynchronously.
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
      if (!writer || !owner) return;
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
