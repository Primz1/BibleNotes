import { createIdleUnloader } from '../whisperLifecycle';

describe('whisper idle unloader', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('releases the model after the idle timeout when no job is active', async () => {
    const release = jest.fn().mockResolvedValue(undefined);
    const unloader = createIdleUnloader({ idleMs: 1000, release });

    unloader.noteStart();
    unloader.noteEnd(); // arms the idle timer (active === 0)
    expect(release).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('never unloads while a job is running (not mid-job)', async () => {
    const release = jest.fn().mockResolvedValue(undefined);
    const unloader = createIdleUnloader({ idleMs: 1000, release });

    unloader.noteStart(); // job running, timer cancelled/never armed
    jest.advanceTimersByTime(100000);
    await Promise.resolve();
    expect(release).not.toHaveBeenCalled();
    expect(unloader.activeJobs()).toBe(1);
  });

  it('does not unload if a new job starts during the idle wait', async () => {
    const release = jest.fn().mockResolvedValue(undefined);
    const unloader = createIdleUnloader({ idleMs: 1000, release });

    unloader.noteStart();
    unloader.noteEnd(); // arm
    jest.advanceTimersByTime(500);
    unloader.noteStart(); // second job begins → cancels pending unload
    jest.advanceTimersByTime(1000);
    await Promise.resolve();
    expect(release).not.toHaveBeenCalled();
  });

  it('touch() pushes the idle deadline out while idle', async () => {
    const release = jest.fn().mockResolvedValue(undefined);
    const unloader = createIdleUnloader({ idleMs: 1000, release });

    unloader.noteStart();
    unloader.noteEnd();
    jest.advanceTimersByTime(900);
    unloader.touch(); // reset the 1000ms timer
    jest.advanceTimersByTime(900);
    await Promise.resolve();
    expect(release).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);
    await Promise.resolve();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('releaseIfIdle() frees immediately when idle, and is a no-op mid-job', async () => {
    const release = jest.fn().mockResolvedValue(undefined);
    const unloader = createIdleUnloader({ idleMs: 100000, release });

    await unloader.releaseIfIdle();
    expect(release).toHaveBeenCalledTimes(1);

    release.mockClear();
    unloader.noteStart();
    await unloader.releaseIfIdle(); // mid-job → must not release
    expect(release).not.toHaveBeenCalled();
  });
});
