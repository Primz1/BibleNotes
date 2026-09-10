import { create } from 'zustand';

import type { TranscribeProgress } from '@/src/features/transcription/whisper';

/**
 * Whose transcription is running, and how far along.
 *
 * Hoisted out of `SermonAudioPanel` for the same reason the recorder was: the
 * split view unmounts that panel whenever the bottom pane switches to Bible or
 * Study. With the state local, coming back showed "Transcribe" again on a clip
 * already being transcribed — tapping it called into whisper.rn a second time
 * and threw "Context is already transcribing".
 *
 * whisper.rn holds a single native context, so this is also the app-wide lock:
 * `begin` returns false when one is already in flight.
 */

type TranscriptionState = {
  /** Attachment currently being transcribed, or null when idle. */
  attachmentId: string | null;
  /** Note it belongs to, so a different note's panel doesn't claim the result. */
  noteId: string | null;
  progress: TranscribeProgress | null;
  /**
   * A cancel has been asked for but the run hasn't unwound yet. Whisper only
   * notices between decode steps, so this is the window where the button has
   * to stop offering itself and say what it's doing.
   */
  cancelling: boolean;
  /**
   * Clips the user explicitly chose not to transcribe, this session.
   *
   * The recorder refuses to start while an untranscribed clip is on the note,
   * which is right for one you forgot about and wrong for one you just
   * cancelled on purpose — without this, cancelling would trade a wait you
   * can't escape for a recorder you can't start. Deliberately not persisted:
   * it records a decision about right now, and a clip you skipped today is a
   * fair thing to be re-offered in a later session.
   */
  skipped: string[];

  /** Take the lock. False means another transcription is already running. */
  begin: (attachmentId: string, noteId: string) => boolean;
  setProgress: (progress: TranscribeProgress | null) => void;
  /** Mark the in-flight run as cancelling; the transcriber does the stopping. */
  beginCancel: () => void;
  /** Remember that this clip was skipped on purpose, so recording stays open. */
  markSkipped: (attachmentId: string) => void;
  end: () => void;
};

export const useTranscriptionStore = create<TranscriptionState>((set, get) => ({
  attachmentId: null,
  noteId: null,
  progress: null,
  cancelling: false,
  skipped: [],

  begin: (attachmentId, noteId) => {
    if (get().attachmentId !== null) return false;
    set({
      attachmentId,
      noteId,
      cancelling: false,
      progress: { phase: 'checking', progress: 0, message: 'Preparing…' },
    });
    return true;
  },

  setProgress: (progress) => set({ progress }),

  beginCancel: () => {
    if (get().attachmentId === null) return;
    set({
      cancelling: true,
      progress: { phase: 'checking', progress: 0, message: 'Stopping…' },
    });
  },

  markSkipped: (attachmentId) =>
    set((s) =>
      s.skipped.includes(attachmentId) ? s : { skipped: [...s.skipped, attachmentId] }
    ),

  end: () =>
    set({ attachmentId: null, noteId: null, progress: null, cancelling: false }),
}));
