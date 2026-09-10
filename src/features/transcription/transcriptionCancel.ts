/**
 * Cancellation signal shared by the native transcriber and its web stub.
 *
 * Lives outside both `whisper` modules because Metro resolves a different one
 * per platform: a class declared in each would be two distinct identities, and
 * `instanceof` across that boundary would quietly return false. Callers test
 * with `isTranscriptionCancelled` for the same reason.
 */
export class TranscriptionCancelledError extends Error {
  constructor(message = 'Transcription cancelled') {
    super(message);
    this.name = 'TranscriptionCancelledError';
  }
}

/**
 * True when a rejection is a deliberate cancel rather than a failure.
 *
 * Name-based rather than `instanceof` so it survives the platform module
 * split, and so a cancel that surfaces as a whisper.rn abort rejection can be
 * re-thrown as this error without losing the distinction.
 */
export function isTranscriptionCancelled(e: unknown): boolean {
  return e instanceof Error && e.name === 'TranscriptionCancelledError';
}
