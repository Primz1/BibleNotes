import {
  formatClock,
  isCapturing,
  isFinishing,
  useRecorderStore,
  WAVEFORM_BARS,
  type RecorderControls,
} from '../recorderStore';

function fakeControls(): RecorderControls {
  return {
    start: async () => {},
    pause: () => {},
    resume: () => {},
    stop: async () => {},
  };
}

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

  it('holds the note through stopping and saving, releasing it only at the end', () => {
    // The capture is over but the WAV and the attachment row are still being
    // written. Dropping to idle here is what let the UI offer a Stop button
    // with nothing behind it.
    useRecorderStore.getState().beginSession('note-1');
    useRecorderStore.getState().setStatus('stopping');
    expect(useRecorderStore.getState().noteId).toBe('note-1');
    useRecorderStore.getState().setStatus('saving');
    expect(useRecorderStore.getState().noteId).toBe('note-1');
    useRecorderStore.getState().endSession();
    expect(useRecorderStore.getState().status).toBe('idle');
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

describe('status predicates', () => {
  it('treats paused as still capturing, because the stream is still open', () => {
    expect(isCapturing('recording')).toBe(true);
    expect(isCapturing('paused')).toBe(true);
    expect(isCapturing('idle')).toBe(false);
    expect(isCapturing('stopping')).toBe(false);
  });

  it('separates finishing from capturing so the UI can disable rather than hide', () => {
    expect(isFinishing('stopping')).toBe(true);
    expect(isFinishing('saving')).toBe(true);
    expect(isFinishing('recording')).toBe(false);
    expect(isFinishing('idle')).toBe(false);
  });
});

describe('control ownership', () => {
  // Navigating back to a note mounts a second RecorderHost. It used to publish
  // its own controls over the live one, leaving pause and stop wired to a host
  // that had never started anything — so both became silent no-ops while the
  // original capture kept running behind them.
  it('lets a host claim the slot while nothing is recording', () => {
    const host = fakeControls();
    useRecorderStore.getState().registerControls(host);
    expect(useRecorderStore.getState().controls).toBe(host);
  });

  it('refuses to hand a live session to a second host', () => {
    const hostA = fakeControls();
    useRecorderStore.getState().registerControls(hostA);
    useRecorderStore.getState().beginSession('note-1');

    const hostB = fakeControls();
    useRecorderStore.getState().registerControls(hostB);

    expect(useRecorderStore.getState().controls).toBe(hostA);
  });

  it('still refuses while the recording is being written out', () => {
    const hostA = fakeControls();
    useRecorderStore.getState().registerControls(hostA);
    useRecorderStore.getState().beginSession('note-1');
    useRecorderStore.getState().setStatus('saving');

    useRecorderStore.getState().registerControls(fakeControls());

    expect(useRecorderStore.getState().controls).toBe(hostA);
  });

  it('hands over once the session has ended', () => {
    const hostA = fakeControls();
    useRecorderStore.getState().registerControls(hostA);
    useRecorderStore.getState().beginSession('note-1');
    useRecorderStore.getState().endSession();

    const hostB = fakeControls();
    useRecorderStore.getState().registerControls(hostB);

    expect(useRecorderStore.getState().controls).toBe(hostB);
  });

  it('only lets the current owner vacate the slot', () => {
    // A late unmount must not blank out whoever holds the slot now.
    const hostA = fakeControls();
    const hostB = fakeControls();
    useRecorderStore.getState().registerControls(hostA);
    useRecorderStore.getState().releaseControls(hostB);
    expect(useRecorderStore.getState().controls).toBe(hostA);

    useRecorderStore.getState().releaseControls(hostA);
    expect(useRecorderStore.getState().controls).toBeNull();
  });
});
