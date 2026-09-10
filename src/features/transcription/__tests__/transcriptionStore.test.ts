import { useTranscriptionStore } from '../transcriptionStore';
import {
  TranscriptionCancelledError,
  isTranscriptionCancelled,
} from '../transcriptionCancel';

beforeEach(() => {
  useTranscriptionStore.setState({
    attachmentId: null,
    noteId: null,
    progress: null,
    cancelling: false,
    skipped: [],
  });
});

describe('the transcription lock', () => {
  it('refuses a second run while one is in flight', () => {
    const store = useTranscriptionStore.getState();
    expect(store.begin('att-1', 'note-1')).toBe(true);
    expect(useTranscriptionStore.getState().begin('att-2', 'note-1')).toBe(false);
  });

  it('frees the lock on end', () => {
    useTranscriptionStore.getState().begin('att-1', 'note-1');
    useTranscriptionStore.getState().end();
    expect(useTranscriptionStore.getState().begin('att-2', 'note-1')).toBe(true);
  });
});

describe('cancelling', () => {
  it('marks the run as cancelling', () => {
    useTranscriptionStore.getState().begin('att-1', 'note-1');
    useTranscriptionStore.getState().beginCancel();
    expect(useTranscriptionStore.getState().cancelling).toBe(true);
  });

  it('ignores a cancel when nothing is running', () => {
    useTranscriptionStore.getState().beginCancel();
    expect(useTranscriptionStore.getState().cancelling).toBe(false);
  });

  // A stale `cancelling` would make the next run's Cancel button start out
  // disabled, and its row read "Stopping…" before it had begun.
  it('clears cancelling when the next run begins', () => {
    useTranscriptionStore.getState().begin('att-1', 'note-1');
    useTranscriptionStore.getState().beginCancel();
    useTranscriptionStore.getState().end();
    useTranscriptionStore.getState().begin('att-2', 'note-1');
    expect(useTranscriptionStore.getState().cancelling).toBe(false);
  });

  it('clears cancelling on end', () => {
    useTranscriptionStore.getState().begin('att-1', 'note-1');
    useTranscriptionStore.getState().beginCancel();
    useTranscriptionStore.getState().end();
    expect(useTranscriptionStore.getState().cancelling).toBe(false);
  });
});

describe('skipped clips', () => {
  it('remembers a clip the user declined to transcribe', () => {
    useTranscriptionStore.getState().markSkipped('att-1');
    expect(useTranscriptionStore.getState().skipped).toEqual(['att-1']);
  });

  it('does not record the same clip twice', () => {
    useTranscriptionStore.getState().markSkipped('att-1');
    useTranscriptionStore.getState().markSkipped('att-1');
    expect(useTranscriptionStore.getState().skipped).toEqual(['att-1']);
  });

  // Survives `end()` on purpose: the recorder gate reads this after the run
  // has unwound, which is the only moment it matters.
  it('outlives the run it came from', () => {
    useTranscriptionStore.getState().begin('att-1', 'note-1');
    useTranscriptionStore.getState().markSkipped('att-1');
    useTranscriptionStore.getState().end();
    expect(useTranscriptionStore.getState().skipped).toContain('att-1');
  });
});

describe('the cancellation signal', () => {
  it('recognises its own error', () => {
    expect(isTranscriptionCancelled(new TranscriptionCancelledError())).toBe(true);
  });

  // Metro resolves whisper.native.ts and whisper.ts per platform, so the check
  // has to work on a structurally identical error from another module.
  it('recognises a cancel that crossed a module boundary', () => {
    const fromElsewhere = new Error('Transcription cancelled');
    fromElsewhere.name = 'TranscriptionCancelledError';
    expect(isTranscriptionCancelled(fromElsewhere)).toBe(true);
  });

  it('does not mistake a real failure for a cancel', () => {
    expect(isTranscriptionCancelled(new Error('Context is already transcribing'))).toBe(
      false
    );
    expect(isTranscriptionCancelled(null)).toBe(false);
  });
});
