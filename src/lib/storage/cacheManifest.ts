/**
 * cacheManifest — the single registry of every disposable/scratch location the
 * app is allowed to clean, plus the denylist of things it must never touch.
 *
 * THE ONE RULE: only ever free things the app can regenerate by itself, offline.
 * If it isn't declared here as CACHE, cleanup won't find it — so every temporary
 * file the app writes must route through one of these category directories.
 *
 * Nothing in this module reads native paths at import time. `Paths.cache` /
 * `Paths.document` are only touched inside the lazy `roots()` resolvers (via a
 * lazy require), so the module stays importable in tests / non-native bundles.
 */

export type CacheCategoryId =
  | 'whisper-scratch'
  | 'export-temp'
  | 'abandoned-download'
  | 'image-cache'
  | 'thumbnails'
  | 'logs'
  | 'sentry-spool';

export interface EvictionPolicy {
  /** Delete files older than this many ms. Omit to ignore age. */
  maxAgeMs?: number;
  /**
   * When true the whole category is scratch that is only meaningful mid-job:
   * eligible on any sweep once the age floor passes (used for completed-job
   * scratch and staged share files).
   */
  disposableWhenIdle?: boolean;
  /** Keep newest files until total bytes fall under this cap; evict oldest. */
  sizeCapBytes?: number;
}

export interface CacheCategory {
  id: CacheCategoryId;
  label: string;
  description: string;
  /** Lazy resolver for the on-disk roots. Returns [] if the platform paths are unavailable. */
  roots: () => string[];
  policy: EvictionPolicy;
  /**
   * True when the directory can hold audio that a note might reference (the one
   * place cleanup could bite real data). Sweeps MUST cross-check the attachments
   * table and the in-progress recording registry before deleting these.
   */
  audioSensitive?: boolean;
  /**
   * Whether this category exists in the current build. Kept in the manifest for
   * completeness/forward-compat even when inactive, so future writers have a home.
   */
  active: boolean;
  /** Optional file-name matcher; when set, only matching files are eligible. */
  matches?: (fileName: string) => boolean;
}

// ── Path helpers (pure) ──────────────────────────────────────────────────────

/** Strip file:// scheme, decode, and drop any trailing slash. Lower-cases nothing. */
export function normalizePath(uri: string): string {
  if (!uri) return '';
  let out = uri.trim();
  try {
    out = decodeURI(out);
  } catch {
    // leave as-is if it isn't valid percent-encoding
  }
  out = out.replace(/^file:\/\//, '');
  out = out.replace(/\/+$/, '');
  return out;
}

export function basename(uri: string): string {
  const norm = normalizePath(uri);
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

/** All normalized key variants for an audio-like path (full path + bare basename). */
export function audioKeys(uri: string): string[] {
  const norm = normalizePath(uri);
  const base = basename(norm);
  const keys = [norm, base];
  // basename without extension (attachment id) — recordings are `{id}.wav`
  const dot = base.lastIndexOf('.');
  if (dot > 0) keys.push(base.slice(0, dot));
  return keys.filter(Boolean);
}

// ── Lazy root resolvers (native only) ────────────────────────────────────────

function cacheChild(...segments: string[]): string | null {
  try {
    // Lazy require: never touch native paths at import time (keeps this module
    // usable in tests / non-native bundles).
    const { Directory, Paths } = require('expo-file-system');
    return new Directory(Paths.cache, ...segments).uri;
  } catch {
    return null;
  }
}

function documentChild(...segments: string[]): string | null {
  try {
    const { Directory, Paths } = require('expo-file-system');
    return new Directory(Paths.document, ...segments).uri;
  } catch {
    return null;
  }
}

function present(...uris: (string | null)[]): string[] {
  return uris.filter((u): u is string => !!u);
}

/** The scratch directory that owns live-recording WAV capture. Single owner (§1). */
export const RECORDINGS_SCRATCH_SEGMENTS = ['recordings'] as const;

export function whisperScratchDirUri(): string | null {
  return cacheChild(...RECORDINGS_SCRATCH_SEGMENTS);
}

// ── Category registry ────────────────────────────────────────────────────────

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Cap on live-capture scratch.
 *
 * Exported because the recorder shows the remaining recording budget derived
 * from it, and two copies of this number would drift apart the first time
 * either was tuned.
 */
export const RECORDINGS_SCRATCH_CAP_BYTES = 128 * 1024 * 1024;

export const CACHE_CATEGORIES: CacheCategory[] = [
  {
    id: 'whisper-scratch',
    label: 'Transcription scratch',
    description:
      'Live-capture WAVs and resampled audio for transcription jobs. Disposable once a job finishes; a note keeps the transcript text.',
    roots: () => present(whisperScratchDirUri()),
    // A day of grace so a transcription interrupted by a crash can still be
    // recovered — but bounded, because capture is 16 kHz mono 16-bit PCM at
    // ~1.9 MB a minute, or 115 MB an hour. Age alone let a couple of hours of
    // recording sit as 200 MB of cache, which reads to a user as a leak.
    // Oldest scratch past the cap is evicted first.
    policy: {
      maxAgeMs: DAY,
      sizeCapBytes: RECORDINGS_SCRATCH_CAP_BYTES,
      disposableWhenIdle: true,
    },
    audioSensitive: true,
    active: true,
  },
  {
    id: 'export-temp',
    label: 'Export & share temp',
    description:
      'PDFs rendered for the share sheet (expo-print). Redundant once the share completes.',
    roots: () => present(cacheChild('Print')),
    policy: { maxAgeMs: HOUR, disposableWhenIdle: true },
    active: true,
  },
  {
    id: 'abandoned-download',
    label: 'Abandoned downloads',
    description:
      'Partial (.part / .download / .tmp) files left by a cancelled model or interlinear download.',
    // Downloads land under the model / interlinear dirs or the recording/print
    // caches; scan just those for partials (kept narrow so the launch sweep is cheap).
    roots: () =>
      present(
        documentChild('whisper-models'),
        documentChild('bible'),
        cacheChild('recordings'),
        cacheChild('Print'),
      ),
    policy: { maxAgeMs: DAY, disposableWhenIdle: true },
    active: true,
    matches: (name) => /\.(part|download|tmp)$/i.test(name),
  },
  {
    id: 'image-cache',
    label: 'Image cache',
    description:
      'expo-image disk cache. Inactive: the app does not render images or depend on expo-image.',
    roots: () => [],
    policy: { sizeCapBytes: 64 * 1024 * 1024 },
    active: false,
  },
  {
    id: 'thumbnails',
    label: 'Thumbnails',
    description:
      'Generated image thumbnails/previews. Inactive: no image attachments are rendered today.',
    roots: () => [],
    policy: { sizeCapBytes: 16 * 1024 * 1024 },
    active: false,
  },
  {
    id: 'logs',
    label: 'App logs',
    description:
      'Rolling on-disk logs. Inactive: logging goes to the console + Sentry, not files.',
    roots: () => [],
    policy: { maxAgeMs: 7 * DAY },
    active: false,
  },
  {
    id: 'sentry-spool',
    label: 'Crash-report spool',
    description:
      'Sentry envelope cache. Managed by the Sentry SDK at its own defaults; not swept manually.',
    roots: () => [],
    policy: {},
    active: false,
  },
];

export function activeCacheCategories(): CacheCategory[] {
  return CACHE_CATEGORIES.filter((c) => c.active);
}

export function getCategory(id: CacheCategoryId): CacheCategory | undefined {
  return CACHE_CATEGORIES.find((c) => c.id === id);
}

// ── Denylist (the denylist wins on any overlap) ──────────────────────────────

/**
 * File-name patterns that must NEVER be deleted, wherever they are found:
 * the databases and their WAL/SHM sidecars, and downloaded Whisper model weights.
 */
const PROTECTED_FILENAME_PATTERNS: RegExp[] = [
  /(^|\/)app\.db($|-wal$|-shm$|-journal$)/i,
  /(^|\/)bible\.db($|-wal$|-shm$|-journal$)/i,
  /(^|\/)study\.db($|-wal$|-shm$|-journal$)/i,
  /(^|\/)interlinear\.db($|-wal$|-shm$|-journal$)/i,
  // Any SQLite database or sidecar, defensively.
  /\.(db|sqlite|sqlite3)($|-wal$|-shm$|-journal$)/i,
  /\.db-(wal|shm|journal)$/i,
  // Whisper model weights are re-downloadable but large; treat as protected, not cache.
  /\.bin$/i,
];

/**
 * Directory prefixes that hold real user data and must never be swept.
 *
 * We intentionally do NOT blanket-protect `whisper-models` / `bible`: completed
 * model weights (`*.bin`) and databases (`*.db`) are already protected by the
 * filename patterns above, while abandoned `*.part` partials inside those dirs
 * SHOULD be cleanable. Live recordings under `audio/` and the SQLite databases
 * are protected as whole directories.
 */
function protectedDirUris(): string[] {
  return present(
    documentChild('audio'), // live recordings referenced by attachments
    sqliteDirUri(), // app.db / bible.db and their WAL/SHM sidecars
  );
}

function sqliteDirUri(): string | null {
  // expo-sqlite stores app.db / bible.db under {document}/SQLite
  return documentChild('SQLite');
}

/**
 * True if a path must never be deleted by any sweep. This is defense-in-depth:
 * sweeps only ever look inside cache category roots, but the denylist is checked
 * again per-file so a mis-declared root can never touch a database or recording.
 */
export function isDenied(uri: string): boolean {
  const norm = normalizePath(uri);
  if (!norm) return true;
  const base = basename(norm);
  if (PROTECTED_FILENAME_PATTERNS.some((re) => re.test(base) || re.test(norm))) {
    return true;
  }
  const protectedDirs = protectedDirUris().map(normalizePath);
  return protectedDirs.some((dir) => norm === dir || norm.startsWith(dir + '/'));
}

/** Buckets used by the Storage screen breakdown. */
export interface StorageBreakdownRoots {
  /** Real recordings — informational, never clearable. */
  recordings: string[];
  /** Fixed study/Bible data — informational, never clearable. */
  studyBible: string[];
  /** The clearable cache set. */
  cache: string[];
}

export function storageBreakdownRoots(): StorageBreakdownRoots {
  const cacheRoots = new Set<string>();
  for (const cat of activeCacheCategories()) {
    for (const r of cat.roots()) cacheRoots.add(r);
  }
  return {
    recordings: present(documentChild('audio')),
    studyBible: present(sqliteDirUri(), documentChild('bible')),
    cache: [...cacheRoots],
  };
}
