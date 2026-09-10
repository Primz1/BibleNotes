import { Directory, File, Paths } from 'expo-file-system';
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

import {
  isLegacyCompressedAudioPath,
  readWavPcm,
} from '@/src/features/transcription/audioFiles';
import {
  buildLivePrompt,
  type LivePromptMode,
} from '@/src/features/transcription/live/livePrompt';
import { TranscriptionCancelledError } from '@/src/features/transcription/transcriptionCancel';
import {
  WHISPER_MODELS,
  type WhisperModelId,
} from '@/src/features/transcription/whisperModels';
import {
  registerWhisperReleaser,
  whisperIdleUnloader,
} from '@/src/lib/memory/whisperLifecycle';

export type { WhisperModelId } from '@/src/features/transcription/whisperModels';
export { WHISPER_MODELS } from '@/src/features/transcription/whisperModels';
export {
  TranscriptionCancelledError,
  isTranscriptionCancelled,
} from '@/src/features/transcription/transcriptionCancel';

export type TranscribeProgress = {
  phase: 'checking' | 'downloading' | 'loading' | 'transcribing' | 'done' | 'error';
  progress: number; // 0–100
  message: string;
};

/**
 * Short initial prompt biases spelling toward sermon / Bible vocabulary.
 * Keep modest — long prompts can dominate decoding context.
 */
const SERMON_WHISPER_PROMPT =
  'Christian sermon. Bible: Genesis Exodus Psalms Isaiah Matthew Mark Luke John Acts Romans Corinthians Galatians Ephesians Philippians Colossians Hebrews James Revelation. Terms: gospel grace covenant Christ Jesus Lord Spirit.';

type WhisperContextLike = {
  transcribe: (
    filePath: string,
    options?: Record<string, unknown>
  ) => { stop: () => void; promise: Promise<{ result: string; segments?: unknown[] }> };
  transcribeData: (
    data: ArrayBuffer | string,
    options?: Record<string, unknown>
  ) => { stop: () => void; promise: Promise<{ result: string; segments?: unknown[] }> };
  release: () => Promise<void>;
};

let context: WhisperContextLike | null = null;
let loadedModelPath: string | null = null;

/**
 * The file transcription currently in flight, if any.
 *
 * `transcribeData` hands back a `stop()` alongside its promise and the batch
 * path used to drop it, which left no way out of a run once it started — on a
 * long sermon that is minutes of the phone being busy with a clip the user has
 * already decided against.
 *
 * `stop` is null until whisper is actually decoding: a cancel can arrive while
 * the model is still downloading or loading, so `cancelled` is the durable
 * signal and every await in `transcribeAudioFile` re-checks it.
 */
type ActiveTranscription = { stop: (() => void) | null; cancelled: boolean };

let activeTranscription: ActiveTranscription | null = null;

/**
 * Ask the in-flight file transcription to stop.
 *
 * Returns false when there was nothing running, so the caller can tell a real
 * cancel from a tap that raced the run finishing on its own. Live-mode chunks
 * are deliberately untouched — they are bounded by their own window and stop
 * with the session.
 */
export function cancelTranscription(): boolean {
  const active = activeTranscription;
  if (!active || active.cancelled) return false;
  active.cancelled = true;
  try {
    active.stop?.();
  } catch {
    // Already finished or torn down — the flag still ends the run.
  }
  return true;
}

/** True while a cancellable file transcription is running. */
export function isTranscribing(): boolean {
  return activeTranscription != null;
}

function modelsDir(): Directory {
  return new Directory(Paths.document, 'whisper-models');
}

export function getModelFile(modelId: WhisperModelId): File {
  const meta = WHISPER_MODELS.find((m) => m.id === modelId)!;
  return new File(modelsDir(), meta.filename);
}

export function isModelDownloaded(modelId: WhisperModelId): boolean {
  try {
    return getModelFile(modelId).exists;
  } catch {
    return false;
  }
}

/** Size on disk of a downloaded model, for the settings row. */
export function whisperModelSizeLabel(modelId: WhisperModelId): string {
  try {
    const size = getModelFile(modelId).size ?? 0;
    return size > 0 ? `${(size / (1024 * 1024)).toFixed(0)} MB` : '';
  } catch {
    return '';
  }
}

/**
 * Remove a downloaded model to reclaim space. Safe to call for a model that
 * was never downloaded.
 */
export function deleteWhisperModel(modelId: WhisperModelId): void {
  try {
    const file = getModelFile(modelId);
    if (file.exists) file.delete();
  } catch {
    // Nothing to reclaim.
  }
}

export function isWhisperNativeAvailable(): boolean {
  if (Platform.OS === 'web') return false;
  try {
    if ((NativeModules as { RNWhisper?: unknown }).RNWhisper) return true;
    // New Architecture: TurboModule may not appear on NativeModules.
    return TurboModuleRegistry.get('RNWhisper') != null;
  } catch {
    return false;
  }
}

export async function ensureWhisperModel(
  modelId: WhisperModelId,
  onProgress?: (p: TranscribeProgress) => void
): Promise<string> {
  const meta = WHISPER_MODELS.find((m) => m.id === modelId);
  if (!meta) throw new Error(`Unknown model: ${modelId}`);

  const dir = modelsDir();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }

  const dest = getModelFile(modelId);
  if (dest.exists && (dest.size ?? 0) > 1_000_000) {
    onProgress?.({ phase: 'checking', progress: 100, message: 'Model ready' });
    return dest.uri;
  }

  onProgress?.({
    phase: 'downloading',
    progress: 0,
    message: `Downloading speech model…`,
  });

  if (dest.exists) dest.delete();

  await File.downloadFileAsync(meta.url, dest, { idempotent: true });

  if (!dest.exists || (dest.size ?? 0) < 1_000_000) {
    throw new Error('Model download failed or file is incomplete.');
  }

  onProgress?.({ phase: 'downloading', progress: 100, message: 'Download complete' });
  return dest.uri;
}

async function getContext(
  modelPath: string,
  onProgress?: (p: TranscribeProgress) => void
): Promise<WhisperContextLike> {
  if (context && loadedModelPath === modelPath) return context;

  if (context) {
    try {
      await context.release();
    } catch {
      // ignore
    }
    context = null;
    loadedModelPath = null;
  }

  onProgress?.({ phase: 'loading', progress: 0, message: 'Getting ready…' });

  // Subpath `index` matches whisper.rn package "exports" (root "." is missing).
  let initWhisper: (options: {
    filePath: string | number;
    isAsset?: boolean;
  }) => Promise<WhisperContextLike>;
  try {
    const mod = await import('whisper.rn/index');
    initWhisper = mod.initWhisper as typeof initWhisper;
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Whisper failed to load. Use a development build (not Expo Go). ${detail}`
    );
  }

  try {
    const filePath = modelPath.replace(/^file:\/\//, '');
    context = (await initWhisper({
      filePath: Platform.OS === 'android' ? filePath : modelPath,
    })) as unknown as WhisperContextLike;
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    throw new Error(
      `Whisper could not start. Use a development / EAS build with native modules linked. ${detail}`
    );
  }
  loadedModelPath = modelPath;

  onProgress?.({ phase: 'loading', progress: 100, message: 'Getting ready…' });
  return context;
}

/** Downmix interleaved int16 stereo (or multi-channel) to mono. */
function toMonoInt16(pcm: ArrayBuffer, channels: number): ArrayBuffer {
  if (channels <= 1) return pcm;
  const input = new Int16Array(pcm);
  const frames = Math.floor(input.length / channels);
  const mono = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) {
      sum += input[i * channels + c] ?? 0;
    }
    mono[i] = Math.max(-32768, Math.min(32767, Math.round(sum / channels)));
  }
  return mono.buffer;
}

/**
 * Batch-transcribe a local WAV file with whisper.rn via raw PCM (`transcribeData`).
 * Requires a development / EAS build (not Expo Go).
 */
export async function transcribeAudioFile(
  audioUri: string,
  opts: {
    modelId?: WhisperModelId;
    onProgress?: (p: TranscribeProgress) => void;
  } = {}
): Promise<string> {
  if (!isWhisperNativeAvailable()) {
    throw new Error(
      'Whisper needs a development build. Run `npx expo prebuild` then `npx expo run:android` (or run:ios). It does not work in Expo Go.'
    );
  }

  if (isLegacyCompressedAudioPath(audioUri)) {
    throw new Error(
      'This clip was saved in an old format. Delete it, then record a new one.'
    );
  }

  const modelId = opts.modelId ?? 'base.en';
  const onProgress = opts.onProgress;

  // One cancellable run at a time — the caller already holds the app-wide
  // transcription lock, and whisper.rn has a single native context anyway.
  const active: ActiveTranscription = { stop: null, cancelled: false };
  activeTranscription = active;

  const throwIfCancelled = () => {
    if (active.cancelled) throw new TranscriptionCancelledError();
  };

  whisperIdleUnloader.noteStart();
  try {
    const modelPath = await ensureWhisperModel(modelId, onProgress);
    throwIfCancelled();
    const ctx = await getContext(modelPath, onProgress);
    throwIfCancelled();

    onProgress?.({ phase: 'transcribing', progress: 0, message: 'Reading audio…' });

    const { pcm, channels } = readWavPcm(audioUri);
    const mono = toMonoInt16(pcm, channels);
    throwIfCancelled();

    onProgress?.({ phase: 'transcribing', progress: 0, message: 'Transcribing…' });

    // Sermon-tuned defaults: English, vocab prompt, greedy decode + modest beam.
    // Model size (Settings) remains the biggest accuracy lever on-device.
    const { stop, promise } = ctx.transcribeData(mono, {
      language: 'en',
      prompt: SERMON_WHISPER_PROMPT,
      temperature: 0,
      beamSize: 5,
      onProgress: (p: number) => {
        whisperIdleUnloader.touch();
        onProgress?.({
          phase: 'transcribing',
          progress: Math.max(0, Math.min(100, p)),
          message: `Transcribing… ${Math.round(p)}%`,
        });
      },
    });

    active.stop = stop;
    // A cancel that landed between building the call and storing its handle
    // set the flag but had no `stop` to reach for. Honour it now.
    if (active.cancelled) stop();

    let result: string | undefined;
    try {
      ({ result } = await promise);
    } catch (e) {
      // An aborted decode may reject rather than resolve, depending on where
      // whisper.cpp was when it was stopped. A cancel is not a failure.
      throwIfCancelled();
      throw e;
    }
    // Stopping mid-decode still resolves with the partial text on some
    // versions; the user asked for none of it.
    throwIfCancelled();

    const text = (result ?? '').trim();
    onProgress?.({ phase: 'done', progress: 100, message: 'Done' });
    return text;
  } finally {
    // Only clear the slot if it is still ours, so a run that overlapped a
    // later one cannot blank out the newer handle on its way out.
    if (activeTranscription === active) activeTranscription = null;
    whisperIdleUnloader.noteEnd();
  }
}

/**
 * Live-window prompt construction lives in `live/livePrompt.ts` (static
 * vocabulary bias + optional rolling prior-window text).
 */

/** True when a context for this model is already resident. */
function isContextLoadedFor(modelPath: string): boolean {
  return context != null && loadedModelPath === modelPath;
}

export type PcmChunkTranscription = {
  text: string;
  /**
   * The native context had to be initialised for this chunk. Between chunks
   * the idle unloader's active count is zero, so an OS memory-pressure event
   * can release the model and make the next chunk pay a full load. Phase 0
   * counts these rather than assuming: if they turn out to be common, the fix
   * is to pin the model for the session, but that trades away memory-pressure
   * reclaim and should not be done on a guess.
   */
  modelReloaded: boolean;
  transcribeMs: number;
};

/**
 * Transcribe one live window of raw int16 PCM.
 *
 * Separate from `transcribeAudioFile` because live mode never touches disk —
 * the PCM comes straight from the capture callback — and because the decode
 * settings differ: greedy rather than a beam search, since a ten-second window
 * has a latency budget the whole-recording path does not.
 *
 * Callers must serialize: whisper.rn holds one native context and a second
 * concurrent call throws "Context is already transcribing".
 */
export async function transcribePcmChunk(
  pcm: ArrayBuffer,
  opts: {
    modelId?: WhisperModelId;
    /** Prior window text for continuity. Ignored when promptMode is static. */
    previousText?: string;
    promptMode?: LivePromptMode;
  } = {}
): Promise<PcmChunkTranscription> {
  if (!isWhisperNativeAvailable()) {
    throw new Error('Live transcription needs a development build.');
  }

  // Default stays Tiny only for callers that have not opted into the live
  // settings path; RecorderHost / LiveSession pass the chosen model explicitly.
  const modelId = opts.modelId ?? 'tiny.en';
  const promptMode = opts.promptMode ?? 'rolling';
  whisperIdleUnloader.noteStart();
  try {
    const modelPath = await ensureWhisperModel(modelId);
    const modelReloaded = !isContextLoadedFor(modelPath);
    const ctx = await getContext(modelPath);

    const startedAt = Date.now();
    const { promise } = ctx.transcribeData(pcm, {
      language: 'en',
      prompt: buildLivePrompt(promptMode, opts.previousText),
      temperature: 0,
      beamSize: 1,
      // Bound the decode. On a failed compression-ratio or logprob check
      // whisper.cpp retries the window at rising temperature, up to six
      // passes — which is unbounded latency inside a loop that has to keep
      // pace with speech. Live mode would rather return a poor window on time
      // than a better one after the preacher has moved on; the stop-time pass
      // re-reads the whole recording with retries enabled anyway.
      temperatureInc: 0,
    });
    const { result } = await promise;

    return {
      text: (result ?? '').trim(),
      modelReloaded,
      transcribeMs: Date.now() - startedAt,
    };
  } finally {
    whisperIdleUnloader.noteEnd();
  }
}

export async function releaseWhisper(): Promise<void> {
  if (!context) return;
  try {
    await context.release();
  } finally {
    context = null;
    loadedModelPath = null;
  }
}

registerWhisperReleaser(releaseWhisper);

/**
 * Keep the model resident for a whole live session.
 *
 * Live mode is idle between windows, which is exactly when memory pressure
 * takes the model away — a Phase 0 run turning windows around in 2.3s lost
 * 19.7s to one reload, and the queue behind it never caught up. Held from
 * session start to session stop, so the gaps stop looking like an opportunity.
 */
export function holdWhisperModel(): void {
  whisperIdleUnloader.hold();
}

export function releaseWhisperHold(): void {
  whisperIdleUnloader.releaseHold();
}
