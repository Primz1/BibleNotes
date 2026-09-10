import type { DetectedReference } from '@/src/features/transcription/detectReferences';
import { useLiveDetectionStore } from '../liveDetectionStore';

function ref(label = 'John 3:16', tier: 'high' | 'medium' = 'high'): DetectedReference {
  return {
    id: label,
    bookId: 43,
    chapter: 3,
    verseStart: 16,
    label,
    preview: 'For God so loved…',
    tier,
    source: 'spoken-citation',
    charRange: [0, 10],
  };
}

const store = () => useLiveDetectionStore.getState();

beforeEach(() => {
  useLiveDetectionStore.setState({
    noteId: null,
    active: false,
    queue: [],
    pending: [],
    inserted: 0,
  });
});

describe('medium-tier offers', () => {
  it('holds a medium reference for confirmation instead of queueing it', () => {
    // The tier contract: nothing medium is ever written unasked.
    store().begin('note-1');
    store().offer(ref('Romans 5:8', 'medium'));
    expect(store().pending).toHaveLength(1);
    expect(store().queue).toHaveLength(0);
  });

  it('moves a confirmed reference into the insertion queue', () => {
    store().begin('note-1');
    store().offer(ref('Romans 5:8', 'medium'));
    store().confirm('Romans 5:8');
    expect(store().pending).toHaveLength(0);
    expect(store().queue.map((q) => q.label)).toEqual(['Romans 5:8']);
  });

  it('drops a dismissed reference without inserting it', () => {
    store().begin('note-1');
    store().offer(ref('Romans 5:8', 'medium'));
    store().dismiss('Romans 5:8');
    expect(store().pending).toHaveLength(0);
    expect(store().queue).toHaveLength(0);
  });

  it('ignores a repeat offer of the same reference', () => {
    store().begin('note-1');
    store().offer(ref('Romans 5:8', 'medium'));
    store().offer(ref('Romans 5:8', 'medium'));
    expect(store().pending).toHaveLength(1);
  });

  it('does not re-offer something already confirmed', () => {
    store().begin('note-1');
    store().offer(ref('Romans 5:8', 'medium'));
    store().confirm('Romans 5:8');
    store().offer(ref('Romans 5:8', 'medium'));
    expect(store().pending).toHaveLength(0);
  });

  it('accepts no offers once the session has ended', () => {
    store().begin('note-1');
    store().end();
    store().offer(ref('Romans 5:8', 'medium'));
    expect(store().pending).toHaveLength(0);
  });

  it('clears leftover offers when a new session begins', () => {
    store().begin('note-1');
    store().offer(ref('Romans 5:8', 'medium'));
    store().begin('note-2');
    expect(store().pending).toHaveLength(0);
  });
});

describe('queueing', () => {
  it('ignores detections when no session is running', () => {
    store().enqueue(ref());
    expect(store().queue).toHaveLength(0);
  });

  it('collects detections once a session begins', () => {
    store().begin('note-1');
    store().enqueue(ref('John 3:16'));
    store().enqueue(ref('Romans 5:8'));
    expect(store().queue).toHaveLength(2);
  });

  it('clears anything left over when a new session begins', () => {
    store().begin('note-1');
    store().enqueue(ref());
    store().begin('note-2');
    expect(store().queue).toHaveLength(0);
    expect(store().inserted).toBe(0);
  });
});

describe('draining', () => {
  it('hands the queue to the note that owns it, once', () => {
    store().begin('note-1');
    store().enqueue(ref());
    expect(store().drain('note-1')).toHaveLength(1);
    expect(store().drain('note-1')).toHaveLength(0);
  });

  it('refuses a note that does not own the queue', () => {
    // Two note screens can be mounted across a navigation; the wrong one must
    // not swallow this note's verses.
    store().begin('note-1');
    store().enqueue(ref());
    expect(store().drain('note-2')).toHaveLength(0);
    expect(store().queue).toHaveLength(1);
  });
});

describe('ending a session', () => {
  it('stops accepting new detections', () => {
    store().begin('note-1');
    store().end();
    store().enqueue(ref());
    expect(store().queue).toHaveLength(0);
  });

  it('still lets the final detections be drained', () => {
    // The last verses of a sermon arrive as the recording is being stopped.
    // Releasing the queue's owner on `end` would drop exactly those.
    store().begin('note-1');
    store().enqueue(ref());
    store().end();
    expect(store().drain('note-1')).toHaveLength(1);
  });
});

describe('inserted count', () => {
  it('accumulates across drains', () => {
    store().begin('note-1');
    store().markInserted(2);
    store().markInserted(3);
    expect(store().inserted).toBe(5);
  });
});
