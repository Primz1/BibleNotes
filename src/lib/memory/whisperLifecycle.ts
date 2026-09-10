/**
 * Whisper model lifecycle — the single biggest RAM consumer (the Small model is
 * ~466 MB on disk with a large resident footprint). It must load on demand when
 * a transcription starts and unload after an idle timeout, never sit resident
 * for the whole session, and NEVER unload mid-job.
 *
 * The unloader is a pure, injectable factory (testable with fake timers). A
 * singleton wires it to `releaseWhisper` via registration so this module has no
 * static dependency on the whisper module (avoids an import cycle).
 */
export interface IdleUnloaderOptions {
  /** Idle time with no active jobs before the model is released. */
  idleMs: number;
  /** Called to actually free the native context. */
  release: () => void | Promise<void>;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (handle: ReturnType<typeof setTimeout>) => void;
  onUnload?: () => void;
}

export interface IdleUnloader {
  /** A transcription began — cancels any pending unload and pins the model. */
  noteStart(): void;
  /** A transcription finished — (re)arms the idle timer if nothing else is active. */
  noteEnd(): void;
  /** Touch activity (e.g. progress) to push the idle deadline out. */
  touch(): void;
  /** Force an unload now iff no job is active (used on memory pressure). */
  releaseIfIdle(): Promise<void>;
  /**
   * Pin the model across a whole session rather than a single job.
   *
   * Live detection transcribes a short window every few seconds, so it is
   * *idle* in the gaps — which is precisely when memory pressure released the
   * model on the A15, and the reload cost 19.7s inside a recording that was
   * otherwise turning windows around in 2.3s. Reloading mid-sermon costs far
   * more than the RAM it returns, so a held model declines both the idle timer
   * and `releaseIfIdle`.
   */
  hold(): void;
  releaseHold(): void;
  activeJobs(): number;
  /** Cancel timers (teardown). */
  dispose(): void;
}

export function createIdleUnloader(options: IdleUnloaderOptions): IdleUnloader {
  const idleMs = Math.max(0, options.idleMs);
  const now = options.now ?? Date.now;
  const setTimer = options.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer ?? ((h) => clearTimeout(h));

  let active = 0;
  /** Session-level pins. Non-zero means "do not unload, whatever else says". */
  let holds = 0;
  let handle: ReturnType<typeof setTimeout> | null = null;
  let lastActivity = now();

  const cancelTimer = (): void => {
    if (handle != null) {
      clearTimer(handle);
      handle = null;
    }
  };

  const arm = (): void => {
    cancelTimer();
    if (active > 0 || holds > 0) return; // never schedule while pinned or running
    handle = setTimer(() => {
      handle = null;
      if (active > 0 || holds > 0) return; // pinned or busy while we waited — abort
      void Promise.resolve(options.release())
        .then(() => options.onUnload?.())
        .catch(() => {
          /* release failures are non-fatal; model stays loaded */
        });
    }, idleMs);
  };

  return {
    noteStart(): void {
      active++;
      lastActivity = now();
      cancelTimer(); // pin the model for the duration of the job
    },
    noteEnd(): void {
      active = Math.max(0, active - 1);
      lastActivity = now();
      if (active === 0) arm();
    },
    touch(): void {
      lastActivity = now();
      if (active === 0) arm();
    },
    hold(): void {
      holds++;
      cancelTimer();
    },
    releaseHold(): void {
      holds = Math.max(0, holds - 1);
      if (holds === 0 && active === 0) arm();
    },
    async releaseIfIdle(): Promise<void> {
      if (active > 0 || holds > 0) return; // never unload mid-job or mid-session
      cancelTimer();
      await Promise.resolve(options.release());
      options.onUnload?.();
    },
    activeJobs(): number {
      return active;
    },
    dispose(): void {
      cancelTimer();
    },
    // Exposed for diagnostics/tests without widening the public surface.
    get lastActivity(): number {
      return lastActivity;
    },
  } as IdleUnloader & { lastActivity: number };
}

// ── Singleton wired to the real whisper release (no import cycle) ─────────────

/** Idle timeout before an unused Whisper model is released. */
export const WHISPER_IDLE_UNLOAD_MS = 90_000;

let releaser: () => void | Promise<void> = () => {};

/** whisper.ts registers its releaser here at module load. */
export function registerWhisperReleaser(fn: () => void | Promise<void>): void {
  releaser = fn;
}

export const whisperIdleUnloader = createIdleUnloader({
  idleMs: WHISPER_IDLE_UNLOAD_MS,
  release: () => releaser(),
});
