/** Map thrown values to short, user-safe copy — never stack traces. */

const FRIENDLY: { pattern: RegExp; message: string }[] = [
  { pattern: /network|fetch|timed?\s*out|offline/i, message: 'Check your connection and try again.' },
  {
    pattern: /database|sqlite|study\.db|topical study|topics table|local storage/i,
    message: 'Couldn’t access local storage. Try restarting the app.',
  },
  {
    pattern: /microphone|record audio|RECORD_AUDIO|speech recognition/i,
    message: 'Permission is required for this action.',
  },
  {
    pattern: /whisper|dev(elopment)?\s*build|expo go/i,
    message: 'Transcription needs the Church Notes development build.',
  },
  {
    pattern: /disk|storage/i,
    message: 'Couldn’t access local storage. Try restarting the app.',
  },
  {
    pattern: /old format|WAV|Whisper-compatible|re-?record/i,
    message: 'Delete this clip and record a new one to transcribe.',
  },
  { pattern: /not found|missing/i, message: 'That item couldn’t be found.' },
];

export function userFacingError(
  error: unknown,
  fallback = 'Something went wrong. Please try again.'
): string {
  const raw =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';

  // Never surface stack-like blobs
  if (!raw || raw.includes('\n') || raw.length > 160 || /at\s+\S+\s+\(/.test(raw)) {
    for (const rule of FRIENDLY) {
      if (raw && rule.pattern.test(raw)) return rule.message;
    }
    return fallback;
  }

  for (const rule of FRIENDLY) {
    if (rule.pattern.test(raw)) return rule.message;
  }

  // Short plain messages are usually fine for the user
  if (/^[A-Za-z0-9 .,'’\-!?]+$/.test(raw) && raw.length <= 120) {
    return raw;
  }

  return fallback;
}
