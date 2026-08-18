import { create } from 'zustand';

/**
 * Recording state, hoisted out of the component tree.
 *
 * The recorder used to live entirely inside `SermonAudioPanel`, which the
 * split view unmounts the moment you switch the bottom pane to Bible or
 * Study. That tore down the audio stream mid-sermon and dropped the
 * `LiveWavWriter` on the floor, losing everything captured so far. The
 * capture engine now lives in `RecorderHost` — mounted once per note screen,
 * outside the split — and every piece of UI reads and drives it through this
 * store instead of owning it.
 */

/** Bars in the live waveform. Enough to read rhythm, few enough to stay cheap. */
export const WAVEFORM_BARS = 44;

/** Minimum gap between level pushes, so a fast buffer callback can't thrash React. */
export const LEVEL_INTERVAL_MS = 55;

export type RecorderStatus = 'idle' | 'recording' | 'paused';

/**
 * Imperative handle registered by the host.
 *
 * The mic lives behind a React hook (`useAudioStream`), so it can only be
 * driven from a mounted component. Rather than have the UI set intent flags
 * and the host watch them with effects — which turns every button press into
 * a render round-trip — the host publishes its controls here and callers
 * invoke them directly.
 */
export type RecorderControls = {
  start: () => Promise<void>;
  pause: () => void;
  resume: () => void;
  stop: () => Promise<void>;
};

/** A finished recording, already saved as an attachment and awaiting transcription. */
export type PendingRecording = {
  /** Note it was saved against — a pane for a different note must not claim it. */
  noteId: string;
  attachmentId: string;
  localPath: string;
};

export type RecorderNotice = { title: string; message: string };

function emptyLevels(): number[] {
  return new Array<number>(WAVEFORM_BARS).fill(0);
}

type RecorderState = {
  status: RecorderStatus;
  /** Note that owns the in-flight recording. Null whenever idle. */
  noteId: string | null;
  elapsedMs: number;
  /** Rolling amplitude history, oldest first, each 0–1. */
  levels: number[];
  notice: RecorderNotice | null;
  /** Set once a recording is saved; cleared by whoever picks it up. */
  pending: PendingRecording | null;
  controls: RecorderControls | null;

  setControls: (controls: RecorderControls | null) => void;
  beginSession: (noteId: string) => void;
  setStatus: (status: RecorderStatus) => void;
  setElapsed: (ms: number) => void;
  pushLevel: (level: number) => void;
  endSession: () => void;
  setNotice: (notice: RecorderNotice | null) => void;
  setPending: (pending: PendingRecording | null) => void;
};

export const useRecorderStore = create<RecorderState>((set) => ({
  status: 'idle',
  noteId: null,
  elapsedMs: 0,
  levels: emptyLevels(),
  notice: null,
  pending: null,
  controls: null,

  setControls: (controls) => set({ controls }),

  beginSession: (noteId) =>
    set({ status: 'recording', noteId, elapsedMs: 0, levels: emptyLevels(), notice: null }),

  setStatus: (status) => set({ status }),

  setElapsed: (elapsedMs) => set({ elapsedMs }),

  pushLevel: (level) =>
    set((s) => {
      const next = s.levels.slice(1);
      next.push(Math.max(0, Math.min(1, level)));
      return { levels: next };
    }),

  endSession: () => set({ status: 'idle', noteId: null, elapsedMs: 0, levels: emptyLevels() }),

  setNotice: (notice) => set({ notice }),

  setPending: (pending) => set({ pending }),
}));

/** True while audio is being captured for this note — paused counts as active. */
export function isRecordingForNote(state: RecorderState, noteId: string): boolean {
  return state.status !== 'idle' && state.noteId === noteId;
}

export function formatClock(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
