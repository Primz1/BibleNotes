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
import { LiveSession } from '@/src/features/transcription/live/liveSession';
import { useLiveDetectionStore } from '@/src/features/transcription/live/liveDetectionStore';
import { isWhisperNativeAvailable } from '@/src/features/transcription/whisper';
import { getBibleDb } from '@/src/database/bible';
import { useBibleStore } from '@/src/features/bible/store';
import { useSettingsStore } from '@/src/features/settings/store';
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
  /**
   * Live Scripture Detection (Beta), spec §6 Phase 0. Null whenever the
   * feature is off — which is the default — so the capture path below is
   * untouched for everyone else.
   */
  const liveRef = useRef<LiveSession | null>(null);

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
      // Second consumer of the same copy: no disk round-trip, no re-reading
      // the in-progress WAV. `pushPcm` appends and returns; transcription
      // drains asynchronously and never blocks capture.
      liveRef.current?.pushPcm(pcm);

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

  /**
   * Spin up live detection if the beta flag is on.
   *
   * Deliberately fire-and-forget and deliberately silent on failure: this is
   * an opt-in beta running alongside the recording, and nothing it does may
   * put a live sermon capture at risk. Read the flag and translation from the
   * stores imperatively so the buffer callback never re-subscribes.
   */
  const startLiveDetection = useCallback(async (noteId: string) => {
    if (!useSettingsStore.getState().liveVerseDetection) return;
    if (!isWhisperNativeAvailable()) return;
    try {
      const bibleDb = await getBibleDb();
      // The recording may have been stopped while the database opened.
      if (statusRef.current === 'idle') return;
      useLiveDetectionStore.getState().begin(noteId);
      const modelId = useSettingsStore.getState().liveWhisperModel;
      liveRef.current = new LiveSession({
        bibleDb,
        translation: useBibleStore.getState().translation,
        // Live model is independent of the batch-mode setting (spec §2).
        // Default is base.en for the accuracy pass; Tiny stays selectable.
        modelId,
        onDetection: ({ reference }) => {
          // Same tier contract as batch mode: high goes in, medium is offered
          // for confirmation and never written unasked (spec §5).
          const live = useLiveDetectionStore.getState();
          if (reference.tier === 'high') live.enqueue(reference);
          else live.offer(reference);
        },
        // One compact line per window, so a two-minute smoke test shows
        // whether anything is working without waiting for the run to end.
        onChunk: (c) => {
          const found = c.detections.length
            ? c.detections.map((d) => `${d.label}/${d.tier[0]}`).join(' ')
            : '—';
          console.log(
            `[live-verse] c${c.index} ${(c.transcribeMs / 1000).toFixed(1)}s ` +
              `rms${c.rms.toFixed(3)} q${c.queueDepth}` +
              `${c.error ? ` ERR ${c.error}` : ''} | ${found} | ${c.text.slice(0, 60)}`
          );
        },
      });
    } catch (e) {
      Sentry.captureException(e);
    }
  }, []);

  /**
   * Finish live detection and hand the native context back.
   *
   * Awaited before the recording is saved, because whisper.rn holds one
   * context: if a chunk is still decoding when the stop-time transcription
   * starts, that throws "Context is already transcribing".
   */
  const stopLiveDetection = useCallback(async () => {
    const session = liveRef.current;
    liveRef.current = null;
    // Stop accepting new detections, but leave the queue and its owning note
    // intact so anything found in the final windows still reaches the note.
    useLiveDetectionStore.getState().end();
    if (!session) return;
    try {
      const metrics = await session.stop();
      // Deliberately not behind __DEV__. The §6 gate run has to happen on a
      // release build — a dev build keeps Metro attached and ships unminified
      // JS, which would make the battery leg meaningless — and this is the
      // only way the numbers leave the device. Read with:
      //   adb logcat -s ReactNativeJS | grep live-verse
      console.log(`[live-verse-phase0]\n${metrics.report()}`);
    } catch (e) {
      Sentry.captureException(e);
    }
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
      void startLiveDetection(noteId);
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
  }, [beginSession, endSession, resetCapture, setNotice, startLiveDetection, stream]);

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

    // Before anything can queue the stop-time transcription.
    await stopLiveDetection();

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
  }, [
    currentElapsed,
    endSession,
    resetCapture,
    setNotice,
    setPending,
    setStatus,
    stopLiveDetection,
    stream,
  ]);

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
      // Abandon live detection whatever else happens — its queue holds a
      // reference to the native whisper context.
      const live = liveRef.current;
      liveRef.current = null;
      if (live) void live.stop().catch(() => {});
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
