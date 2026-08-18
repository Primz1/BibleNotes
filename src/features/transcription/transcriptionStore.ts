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

  /** Take the lock. False means another transcription is already running. */
  begin: (attachmentId: string, noteId: string) => boolean;
  setProgress: (progress: TranscribeProgress | null) => void;
  end: () => void;
};

export const useTranscriptionStore = create<TranscriptionState>((set, get) => ({
  attachmentId: null,
  noteId: null,
  progress: null,

  begin: (attachmentId, noteId) => {
    if (get().attachmentId !== null) return false;
    set({
      attachmentId,
      noteId,
      progress: { phase: 'checking', progress: 0, message: 'Preparing…' },
    });
    return true;
  },

  setProgress: (progress) => set({ progress }),

  end: () => set({ attachmentId: null, noteId: null, progress: null }),
}));

/** True when anything at all is being transcribed right now. */
export function isTranscribing(): boolean {
  return useTranscriptionStore.getState().attachmentId !== null;
}
