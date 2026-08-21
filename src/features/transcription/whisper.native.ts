import { Directory, File, Paths } from 'expo-file-system';
import { NativeModules, Platform, TurboModuleRegistry } from 'react-native';

import {
  isLegacyCompressedAudioPath,
  readWavPcm,
} from '@/src/features/transcription/audioFiles';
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

  whisperIdleUnloader.noteStart();
  try {
    const modelPath = await ensureWhisperModel(modelId, onProgress);
    const ctx = await getContext(modelPath, onProgress);

    onProgress?.({ phase: 'transcribing', progress: 0, message: 'Reading audio…' });

    const { pcm, channels } = readWavPcm(audioUri);
    const mono = toMonoInt16(pcm, channels);

    onProgress?.({ phase: 'transcribing', progress: 0, message: 'Transcribing…' });

    // Sermon-tuned defaults: English, vocab prompt, greedy decode + modest beam.
    // Model size (Settings) remains the biggest accuracy lever on-device.
    const { promise } = ctx.transcribeData(mono, {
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

    const { result } = await promise;
    const text = (result ?? '').trim();
    onProgress?.({ phase: 'done', progress: 100, message: 'Done' });
    return text;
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
