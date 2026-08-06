declare module 'whisper.rn/index' {
  export type TranscribeOptions = {
    language?: string;
    maxLen?: number;
    tokenTimestamps?: boolean;
    prompt?: string;
    temperature?: number;
    beamSize?: number;
    onProgress?: (progress: number) => void;
    onNewSegments?: (segments: unknown) => void;
  };

  export type TranscribeResult = {
    result: string;
    segments: { text: string; t0: number; t1: number }[];
  };

  export type WhisperContext = {
    id: number;
    transcribe: (
      filePath: string | number,
      options?: TranscribeOptions
    ) => { stop: () => void; promise: Promise<TranscribeResult> };
    transcribeData: (
      data: ArrayBuffer | string,
      options?: TranscribeOptions
    ) => { stop: () => void; promise: Promise<TranscribeResult> };
    release: () => Promise<void>;
  };

  export function initWhisper(options: {
    filePath: string | number;
    isAsset?: boolean;
  }): Promise<WhisperContext>;
}
