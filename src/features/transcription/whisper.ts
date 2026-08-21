/**
 * Web / default stub — Metro uses whisper.native.ts on iOS/Android.
 * Keeps whisper.rn and expo-file-system Paths.document out of the web SSR graph.
 */
import type { WhisperModelId } from '@/src/features/transcription/whisperModels';
import { registerWhisperReleaser } from '@/src/lib/memory/whisperLifecycle';

export type { WhisperModelId } from '@/src/features/transcription/whisperModels';
export { WHISPER_MODELS } from '@/src/features/transcription/whisperModels';

export type TranscribeProgress = {
  phase: 'checking' | 'downloading' | 'loading' | 'transcribing' | 'done' | 'error';
  progress: number;
  message: string;
};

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

export async function releaseWhisper(): Promise<void> {
  // no-op
}

registerWhisperReleaser(releaseWhisper);
