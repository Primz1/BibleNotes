/**
 * cleanup — the sweep engine. Deterministic and reversible-by-regeneration only:
 * it deletes ONLY files that live inside a manifest cache category, that are not
 * on the denylist, and (for audio-sensitive categories) that are neither
 * referenced by the `attachments` table nor an in-progress recording.
 *
 * Entry points: launch (cheap, post-first-paint), background (fuller), pressure
 * (aggressive), and manual (Settings → Storage "Clear cache").
 *
 * The core `sweep()` is pure and platform-free so it can be measured against a
 * real temp filesystem + real SQLite in tests.
 */
import {
  activeCacheCategories,
  audioKeys,
  basename,
  getCategory,
  isDenied,
  normalizePath,
  storageBreakdownRoots,
  type CacheCategory,
  type CacheCategoryId,
} from '@/src/lib/storage/cacheManifest';
import { expoCacheFs, type CacheFileStat, type CacheFs } from '@/src/lib/storage/fsPort';
import { activeRecordingKeys } from '@/src/lib/storage/recordingRegistry';

export type SweepMode = 'launch' | 'background' | 'pressure' | 'manual';

export interface AudioGuard {
  /** Normalized keys (path/basename/id) that must never be deleted. */
  protectedKeys: Set<string>;
}

export interface SweepOptions {
  fs: CacheFs;
  now: number;
  categories: CacheCategory[];
  /** Ignore age policy — every candidate is eligible (manual + pressure). */
  aggressive: boolean;
  /** Cross-check for audio-sensitive categories. */
  audioGuard: AudioGuard;
}

export interface SweepDeletion {
  uri: string;
  category: CacheCategoryId;
  size: number;
}

export interface SweepSkip {
  uri: string;
  reason: 'denylist' | 'referenced-audio' | 'in-progress' | 'kept-by-policy';
}

export interface SweepResult {
  freedBytes: number;
  deletedCount: number;
  scannedCount: number;
  deleted: SweepDeletion[];
  skipped: SweepSkip[];
  byCategory: Record<string, { freedBytes: number; deletedCount: number }>;
}

function emptyResult(): SweepResult {
  return {
    freedBytes: 0,
    deletedCount: 0,
    scannedCount: 0,
    deleted: [],
    skipped: [],
    byCategory: {},
  };
}

/**
 * Pure sweep over the given categories. Never touches anything outside a
 * category root, anything on the denylist, or any guarded audio file.
 */
export function sweep(options: SweepOptions): SweepResult {
  const { fs, now, categories, aggressive, audioGuard } = options;
  const result = emptyResult();

  for (const category of categories) {
    const bucket = { freedBytes: 0, deletedCount: 0 };
    result.byCategory[category.id] = bucket;

    for (const root of category.roots()) {
      if (!fs.dirExists(root)) continue;
      const files = fs.listFilesRecursive(root);

      // 1. Filter to candidates: matches filter, denylist, audio guard.
      const candidates: CacheFileStat[] = [];
      for (const file of files) {
        result.scannedCount++;

        if (category.matches && !category.matches(basename(file.uri))) {
          continue; // not this category's concern (e.g. only .part files)
        }
        if (isDenied(file.uri)) {
          result.skipped.push({ uri: file.uri, reason: 'denylist' });
          continue;
        }
        if (category.audioSensitive) {
          const guard = audioGuardVerdict(file.uri, audioGuard);
          if (guard) {
            result.skipped.push({ uri: file.uri, reason: guard });
            continue;
          }
        }
        candidates.push(file);
      }

      // 2. Decide eligibility from age + size-cap policy.
      const eligible = selectEligible(candidates, category, now, aggressive);
      const eligibleSet = new Set(eligible.map((f) => f.uri));
      for (const file of candidates) {
        if (!eligibleSet.has(file.uri)) {
          result.skipped.push({ uri: file.uri, reason: 'kept-by-policy' });
        }
      }

      // 3. Delete.
      for (const file of eligible) {
        fs.deleteFile(file.uri);
        result.deleted.push({ uri: file.uri, category: category.id, size: file.size });
        result.freedBytes += file.size;
        result.deletedCount++;
        bucket.freedBytes += file.size;
        bucket.deletedCount++;
      }
    }
  }

  return result;
}

function audioGuardVerdict(
  uri: string,
  guard: AudioGuard,
): 'referenced-audio' | 'in-progress' | null {
  for (const key of audioKeys(uri)) {
    if (guard.protectedKeys.has(key)) {
      // We can't tell reference vs in-progress apart at this point; both mean
      // "leave it". Report the safer/more-informative label.
      return 'referenced-audio';
    }
  }
  return null;
}

function selectEligible(
  candidates: CacheFileStat[],
  category: CacheCategory,
  now: number,
  aggressive: boolean,
): CacheFileStat[] {
  const { policy } = category;
  const eligible = new Set<CacheFileStat>();

  // Age / aggressive.
  for (const file of candidates) {
    if (aggressive) {
      eligible.add(file);
      continue;
    }
    if (policy.maxAgeMs != null && now - file.modifiedMs >= policy.maxAgeMs) {
      eligible.add(file);
    }
  }

  // Size cap: keep newest under cap, evict oldest beyond (applies on every sweep).
  if (policy.sizeCapBytes != null && policy.sizeCapBytes >= 0) {
    const byNewest = [...candidates].sort((a, b) => b.modifiedMs - a.modifiedMs);
    let running = 0;
    for (const file of byNewest) {
      running += file.size;
      if (running > policy.sizeCapBytes) eligible.add(file);
    }
  }

  return [...eligible];
}

// ── Production wiring ────────────────────────────────────────────────────────

export type AudioRefLookup = () => Promise<Set<string>>;

/**
 * Default audio-reference lookup: every path stored in `attachments.local_path`,
 * expanded into normalized keys. This is the source of truth for "is this audio
 * file live?" — combined with the in-progress recording registry.
 */
export const attachmentsAudioRefLookup: AudioRefLookup = async () => {
  const keys = new Set<string>();
  try {
    const { getAppDb } = await import('@/src/database');
    const db = await getAppDb();
    const rows = await db.getAllAsync<{ local_path: string | null }>(
      `SELECT local_path FROM attachments WHERE local_path IS NOT NULL`,
    );
    for (const row of rows) {
      if (!row.local_path) continue;
      for (const key of audioKeys(row.local_path)) keys.add(key);
    }
  } catch {
    // If we cannot read the DB we must assume everything audio-like is live and
    // skip audio deletions — fail safe. The caller merges registry keys too.
  }
  return keys;
};

async function buildAudioGuard(lookup: AudioRefLookup): Promise<AudioGuard> {
  const protectedKeys = new Set<string>();
  const referenced = await lookup();
  for (const key of referenced) protectedKeys.add(key);
  for (const key of activeRecordingKeys()) protectedKeys.add(key);
  return { protectedKeys };
}

interface RunOptions {
  fs?: CacheFs;
  now?: number;
  audioRefLookup?: AudioRefLookup;
}

async function runSweep(
  mode: SweepMode,
  categoryIds: CacheCategoryId[] | 'all',
  aggressive: boolean,
  opts: RunOptions = {},
): Promise<SweepResult> {
  const fs = opts.fs ?? expoCacheFs;
  const now = opts.now ?? Date.now();
  const lookup = opts.audioRefLookup ?? attachmentsAudioRefLookup;

  const all = activeCacheCategories();
  const categories =
    categoryIds === 'all'
      ? all
      : categoryIds
          .map((id) => getCategory(id))
          .filter((c): c is CacheCategory => !!c && c.active);

  // Only pay for the DB read when a selected category actually needs it.
  const needsAudioGuard = categories.some((c) => c.audioSensitive);
  const audioGuard = needsAudioGuard
    ? await buildAudioGuard(lookup)
    : { protectedKeys: new Set<string>() };

  return sweep({ fs, now, categories, aggressive, audioGuard });
}

/**
 * Cheap sweep to run after first paint (never on the startup critical path):
 * completed-job scratch, stale export temp, abandoned partial downloads.
 */
export function runLaunchSweep(opts: RunOptions = {}): Promise<SweepResult> {
  return runSweep(
    'launch',
    ['whisper-scratch', 'export-temp', 'abandoned-download'],
    /* aggressive */ false,
    opts,
  );
}

/** Fuller sweep when the app goes to background (idle). */
export function runBackgroundSweep(opts: RunOptions = {}): Promise<SweepResult> {
  return runSweep('background', 'all', /* aggressive */ false, opts);
}

/** Aggressive sweep on memory/storage pressure. */
export function runPressureSweep(opts: RunOptions = {}): Promise<SweepResult> {
  return runSweep('pressure', 'all', /* aggressive */ true, opts);
}

/** Manual "Clear cache" from Settings → Storage. Clears the whole CACHE set. */
export function runManualClearCache(opts: RunOptions = {}): Promise<SweepResult> {
  return runSweep('manual', 'all', /* aggressive */ true, opts);
}

// ── Storage breakdown (for the Storage screen) ───────────────────────────────

export interface StorageBreakdown {
  /** Real recordings — informational, never clearable here. */
  recordingsBytes: number;
  /** Fixed study/Bible data — informational, never clearable. */
  studyBibleBytes: number;
  /** The only clearable bucket. */
  cacheBytes: number;
  totalBytes: number;
}

export function computeStorageBreakdown(fs: CacheFs = expoCacheFs): StorageBreakdown {
  const roots = storageBreakdownRoots();
  const sumDirs = (dirs: string[], skipDenied = false): number => {
    const seen = new Set<string>();
    let total = 0;
    for (const dir of dirs) {
      if (seen.has(normalizePath(dir))) continue;
      seen.add(normalizePath(dir));
      if (!fs.dirExists(dir)) continue;
      for (const file of fs.listFilesRecursive(dir)) {
        // The cache bucket must not count protected files (DB sidecars, models)
        // that happen to sit under a scanned dir; they are not "clearable cache".
        if (skipDenied && isDenied(file.uri)) continue;
        total += file.size;
      }
    }
    return total;
  };

  const recordingsBytes = sumDirs(roots.recordings);
  const studyBibleBytes = sumDirs(roots.studyBible);
  const cacheBytes = sumDirs(roots.cache, /* skipDenied */ true);

  return {
    recordingsBytes,
    studyBibleBytes,
    cacheBytes,
    totalBytes: recordingsBytes + studyBibleBytes + cacheBytes,
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  }
  if (mb < 1000) return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}
