import { create } from 'zustand';

import type { DetectedReference } from '@/src/features/transcription/detectReferences';

/**
 * Hand-off from the live detector to whoever owns the note document.
 *
 * A queue rather than a direct call, for the same reason `recorderStore` holds
 * `pending`: the detector lives in `RecorderHost` at the app root and outlives
 * every screen, while the document lives in `note/[id]`, which unmounts the
 * moment you navigate away. Detections found while the note is off screen wait
 * here and land, in preaching order, when it comes back.
 *
 * High-confidence references are queued for insertion outright. Medium ones
 * land in `pending` instead and wait to be confirmed (spec §5, acceptance
 * test 3) — same tier meaning as batch mode, just offered during the sermon
 * rather than after it.
 *
 * Note that the stop-time pass over the full recording *also* re-finds medium
 * references, with the larger model and quotation recovery, and offers them in
 * the existing strip. A live chip the user ignores is therefore not lost — it
 * comes back at stop, better. Dismissing one here only dismisses it for now.
 */

type LiveDetectionState = {
  /**
   * Note the queue belongs to. Survives the session ending, so detections
   * that landed as the recording stopped can still be drained — those are
   * usually the verses the preacher finished on.
   */
  noteId: string | null;
  /** True only while a live session is running and may still enqueue. */
  active: boolean;
  /** Awaiting insertion. Drained by the note screen. */
  queue: DetectedReference[];
  /** Medium-tier, awaiting the user's confirmation. Never auto-inserted. */
  pending: DetectedReference[];
  /** Ribbons actually placed this session, for the recorder's live marker. */
  inserted: number;

  begin: (noteId: string) => void;
  enqueue: (reference: DetectedReference) => void;
  /** Offer a medium-tier reference for confirmation. */
  offer: (reference: DetectedReference) => void;
  /** Accept a pending reference — it becomes an ordinary queued insertion. */
  confirm: (id: string) => void;
  dismiss: (id: string) => void;
  /** Take everything pending. Returns [] when the note doesn't own the queue. */
  drain: (noteId: string) => DetectedReference[];
  markInserted: (count: number) => void;
  end: () => void;
};

export const useLiveDetectionStore = create<LiveDetectionState>((set, get) => ({
  noteId: null,
  active: false,
  queue: [],
  pending: [],
  inserted: 0,

  begin: (noteId) =>
    set({ noteId, active: true, queue: [], pending: [], inserted: 0 }),

  enqueue: (reference) =>
    set((s) => (s.active ? { queue: [...s.queue, reference] } : {})),

  offer: (reference) =>
    set((s) => {
      if (!s.active) return {};
      // The session ledger already suppresses repeats, but a reference the
      // user has since confirmed is in `queue`, not the pending list — so
      // check both before offering the same verse twice.
      const known =
        s.pending.some((p) => p.id === reference.id) ||
        s.queue.some((q) => q.id === reference.id);
      return known ? {} : { pending: [...s.pending, reference] };
    }),

  confirm: (id) =>
    set((s) => {
      const hit = s.pending.find((p) => p.id === id);
      if (!hit) return {};
      return {
        pending: s.pending.filter((p) => p.id !== id),
        queue: [...s.queue, hit],
      };
    }),

  dismiss: (id) => set((s) => ({ pending: s.pending.filter((p) => p.id !== id) })),

  drain: (noteId) => {
    const s = get();
    // A different note's screen must not swallow this note's detections.
    if (s.noteId !== noteId || s.queue.length === 0) return [];
    set({ queue: [] });
    return s.queue;
  },

  markInserted: (count) => set((s) => ({ inserted: s.inserted + count })),

  end: () => set({ active: false }),
}));
