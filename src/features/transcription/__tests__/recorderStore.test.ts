import {
  formatClock,
  useRecorderStore,
  WAVEFORM_BARS,
} from '../recorderStore';

const initial = useRecorderStore.getState();

beforeEach(() => {
  useRecorderStore.setState({
    status: 'idle',
    noteId: null,
    elapsedMs: 0,
    levels: new Array<number>(WAVEFORM_BARS).fill(0),
    notice: null,
    pending: null,
    controls: null,
  });
});

afterAll(() => {
  useRecorderStore.setState(initial);
});

describe('formatClock', () => {
  it('formats under a minute', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(7_400)).toBe('0:07');
  });

  it('rolls over into minutes', () => {
    expect(formatClock(60_000)).toBe('1:00');
    expect(formatClock(3_723_000)).toBe('62:03');
  });

  it('clamps negatives rather than printing a minus sign', () => {
    expect(formatClock(-500)).toBe('0:00');
  });
});

describe('level history', () => {
  it('keeps the bar count fixed as samples arrive', () => {
    for (let i = 0; i < WAVEFORM_BARS * 2; i++) {
      useRecorderStore.getState().pushLevel(0.5);
    }
    expect(useRecorderStore.getState().levels).toHaveLength(WAVEFORM_BARS);
  });

  it('appends the newest sample at the end', () => {
    useRecorderStore.getState().pushLevel(0.75);
    const levels = useRecorderStore.getState().levels;
    expect(levels[levels.length - 1]).toBe(0.75);
  });

  it('clamps samples into 0–1', () => {
    useRecorderStore.getState().pushLevel(4);
    useRecorderStore.getState().pushLevel(-2);
    const levels = useRecorderStore.getState().levels;
    expect(levels[levels.length - 2]).toBe(1);
    expect(levels[levels.length - 1]).toBe(0);
  });
});

describe('session lifecycle', () => {
  it('claims the note when a session begins', () => {
    useRecorderStore.getState().beginSession('note-1');
    const s = useRecorderStore.getState();
    expect(s.status).toBe('recording');
    expect(s.noteId).toBe('note-1');
    expect(s.elapsedMs).toBe(0);
  });

  it('clears a stale notice when a new session begins', () => {
    useRecorderStore.getState().setNotice({ title: 'Old', message: 'Old failure' });
    useRecorderStore.getState().beginSession('note-1');
    expect(useRecorderStore.getState().notice).toBeNull();
  });

  it('wipes the waveform between sessions so the old one does not linger', () => {
    useRecorderStore.getState().beginSession('note-1');
    useRecorderStore.getState().pushLevel(0.9);
    useRecorderStore.getState().endSession();
    expect(useRecorderStore.getState().levels.every((l) => l === 0)).toBe(true);
  });

  it('releases the note on end', () => {
    useRecorderStore.getState().beginSession('note-1');
    useRecorderStore.getState().endSession();
    const s = useRecorderStore.getState();
    expect(s.status).toBe('idle');
    expect(s.noteId).toBeNull();
  });

  it('keeps a pending recording across the session ending', () => {
    // The audio pane may be unmounted when the recording stops; the result has
    // to survive until something claims it.
    useRecorderStore.getState().beginSession('note-1');
    useRecorderStore
      .getState()
      .setPending({ noteId: 'note-1', attachmentId: 'a1', localPath: '/tmp/a1.wav' });
    useRecorderStore.getState().endSession();
    expect(useRecorderStore.getState().pending).toEqual({
      noteId: 'note-1',
      attachmentId: 'a1',
      localPath: '/tmp/a1.wav',
    });
  });
});
