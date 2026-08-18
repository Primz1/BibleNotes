import {
  audioKeys,
  basename,
  isDenied,
  normalizePath,
  activeCacheCategories,
  CACHE_CATEGORIES,
} from '../cacheManifest';

describe('cacheManifest path helpers', () => {
  it('normalizePath strips file:// and trailing slashes', () => {
    expect(normalizePath('file:///var/app/cache/recordings/')).toBe('/var/app/cache/recordings');
    expect(normalizePath('/a/b/c')).toBe('/a/b/c');
    expect(normalizePath('')).toBe('');
  });

  it('basename returns the final path segment', () => {
    expect(basename('file:///a/b/sermon-1.wav')).toBe('sermon-1.wav');
    expect(basename('sermon-1.wav')).toBe('sermon-1.wav');
  });

  it('audioKeys yields path, basename, and id (basename without ext)', () => {
    const keys = audioKeys('file:///docs/audio/abc123.wav');
    expect(keys).toContain('/docs/audio/abc123.wav');
    expect(keys).toContain('abc123.wav');
    expect(keys).toContain('abc123');
  });
});

describe('cacheManifest denylist', () => {
  it('protects databases and their WAL/SHM sidecars anywhere', () => {
    expect(isDenied('file:///x/SQLite/app.db')).toBe(true);
    expect(isDenied('file:///x/SQLite/app.db-wal')).toBe(true);
    expect(isDenied('file:///x/SQLite/app.db-shm')).toBe(true);
    expect(isDenied('file:///x/SQLite/bible.db')).toBe(true);
    expect(isDenied('file:///x/bible/interlinear.db')).toBe(true);
    // A DB sidecar sitting inside a cache dir must still be protected.
    expect(isDenied('file:///x/cache/recordings/app.db-wal')).toBe(true);
    expect(isDenied('file:///x/cache/scratch.sqlite')).toBe(true);
  });

  it('protects completed Whisper model weights (*.bin)', () => {
    expect(isDenied('file:///x/whisper-models/ggml-small.en.bin')).toBe(true);
  });

  it('does not protect ordinary scratch (wav / part / pdf)', () => {
    expect(isDenied('file:///x/cache/recordings/sermon-1.wav')).toBe(false);
    expect(isDenied('file:///x/whisper-models/ggml-base.en.bin.part')).toBe(false);
    expect(isDenied('file:///x/cache/Print/export.pdf')).toBe(false);
  });
});

describe('cacheManifest registry', () => {
  it('exposes the active cache categories', () => {
    const active = activeCacheCategories().map((c) => c.id);
    expect(active).toEqual(
      expect.arrayContaining(['whisper-scratch', 'export-temp', 'abandoned-download']),
    );
  });

  it('marks the whisper scratch category audio-sensitive', () => {
    const whisper = CACHE_CATEGORIES.find((c) => c.id === 'whisper-scratch');
    expect(whisper?.audioSensitive).toBe(true);
  });
});
