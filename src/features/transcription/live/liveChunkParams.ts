import type { WhisperModelId } from '@/src/features/transcription/whisperModels';

/**
 * Window / hop presets per live-mode model.
 *
 * The hop is the latency floor; the window is what Whisper sees. Larger models
 * need longer hops so transcription stays ahead of real time on a mid-range
 * phone (Galaxy A15 numbers: tiny.en ~1.8s per 10s of audio).
 *
 * Still constructor overrides on `LiveSession` — Phase 0 retunes from device
 * evidence, it does not rewrite these defaults every time.
 */
export type LiveChunkParams = {
  windowMs: number;
  hopMs: number;
};

export const LIVE_CHUNK_PARAMS: Record<WhisperModelId, LiveChunkParams> = {
  // Measured on A15: ~2.3s decode for a 6s window. Overlap stays at 3s.
  'tiny.en': { windowMs: 6_000, hopMs: 3_000 },
  // Spec §2 / handover: ~2–3× tiny. 10s/5s keeps RTF headroom and trades
  // ~2s of latency for the accuracy we are measuring next.
  'base.en': { windowMs: 10_000, hopMs: 5_000 },
  // Unmeasured on this chip — starting conservative so the queue does not
  // back up before the first gate numbers exist.
  'small.en': { windowMs: 15_000, hopMs: 10_000 },
};

export function liveChunkParamsFor(modelId: WhisperModelId): LiveChunkParams {
  return LIVE_CHUNK_PARAMS[modelId];
}
