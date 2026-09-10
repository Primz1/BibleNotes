/**
 * Web / default stub — Metro uses whisper.native.ts on iOS/Android.
 * Keeps whisper.rn and expo-file-system Paths.document out of the web SSR graph.
 */
import type { WhisperModelId } from '@/src/features/transcription/whisperModels';
import { registerWhisperReleaser } from '@/src/lib/memory/whisperLifecycle';

export type { WhisperModelId } from '@/src/features/transcription/whisperModels';
export { WHISPER_MODELS } from '@/src/features/transcription/whisperModels';
export {
  TranscriptionCancelledError,
  isTranscriptionCancelled,
} from '@/src/features/transcription/transcriptionCancel';

export type TranscribeProgress = {
  phase: 'checking' | 'downloading' | 'loading' | 'transcribing' | 'done' | 'error';
  progress: number;
  message: string;
};

/**
 * Present only so this stub matches the native module's shape — Expo Go and web
 * both land here, and a missing export is a bundling error rather than a
 * graceful degradation. There is no model on disk in either environment.
 */
export function getModelFile(_modelId: WhisperModelId): null {
  return null;
}

export function isModelDownloaded(_modelId: WhisperModelId): boolean {
  return false;
}

export function whisperModelSizeLabel(_modelId: WhisperModelId): string {
  return '';
}

export function deleteWhisperModel(_modelId: WhisperModelId): void {
  // No local models on web.
}

export function isWhisperNativeAvailable(): boolean {
  return false;
}

export async function ensureWhisperModel(
  _modelId: WhisperModelId,
  _onProgress?: (p: TranscribeProgress) => void
): Promise<string> {
  throw new Error('On-device transcription is not available on web.');
}

export async function transcribeAudioFile(
  _audioUri: string,
  _opts: {
    modelId?: WhisperModelId;
    onProgress?: (p: TranscribeProgress) => void;
  } = {}
): Promise<string> {
  throw new Error('On-device transcription is not available on web.');
}

export type PcmChunkTranscription = {
  text: string;
  modelReloaded: boolean;
  transcribeMs: number;
};

export async function transcribePcmChunk(
  _pcm: ArrayBuffer,
  _opts: {
    modelId?: WhisperModelId;
    previousText?: string;
    promptMode?: 'static' | 'rolling';
  } = {}
): Promise<PcmChunkTranscription> {
  throw new Error('On-device transcription is not available on web.');
}

/** Nothing ever runs here, so there is never anything to cancel. */
export function cancelTranscription(): boolean {
  return false;
}

export function isTranscribing(): boolean {
  return false;
}

export async function releaseWhisper(): Promise<void> {
  // no-op
}

registerWhisperReleaser(releaseWhisper);

/** No model to hold on web — live detection never starts here. */
export function holdWhisperModel(): void {}

export function releaseWhisperHold(): void {}
