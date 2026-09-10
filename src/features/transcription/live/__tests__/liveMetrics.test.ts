import {
  LiveMetrics,
  rmsLevel,
  SILENCE_RMS,
  type ChunkRecord,
  type DetectionRecord,
} from '../liveMetrics';

function detection(over: Partial<DetectionRecord> = {}): DetectionRecord {
  return {
    chunkIndex: 0,
    label: 'John 3:16',
    tier: 'high',
    source: 'spoken-citation',
    admitted: true,
    audioPosMs: 0,
    detectedAtMs: 3000,
    latencyMs: 3000,
    ...over,
  };
}

function chunk(over: Partial<ChunkRecord> = {}): ChunkRecord {
  return {
    index: 0,
    startMs: 0,
    endMs: 10_000,
    audioMs: 10_000,
    partial: false,
    peak: 0.4,
    rms: 0.1,
    transcribeMs: 2000,
    scanMs: 20,
    text: 'turn to John chapter 3 verse 16',
    wordCount: 7,
    queueDepth: 0,
    modelReloaded: false,
    detections: [],
    ...over,
  };
}

describe('rmsLevel', () => {
  it('reads silence as zero', () => {
    expect(rmsLevel(new Int16Array(1000).buffer)).toBe(0);
  });

  it('reads a loud signal well above the silence floor', () => {
    const samples = new Int16Array(1000);
    for (let i = 0; i < samples.length; i++) samples[i] = i % 2 ? 8000 : -8000;
    expect(rmsLevel(samples.buffer)).toBeGreaterThan(SILENCE_RMS);
  });

  it('is not fooled by a single spike the way peak is', () => {
    // One chair scrape in an otherwise silent ten-second window must not read
    // as speech, or a hallucination gets filed as a genuine misparse.
    // 160,000 samples is a real window: 10s of 16 kHz mono.
    const samples = new Int16Array(160_000);
    samples[0] = 32000;
    samples[97] = -32000;
    expect(rmsLevel(samples.buffer)).toBeLessThan(SILENCE_RMS);
  });

  it('reads sustained quiet speech as speech', () => {
    // The threshold has to sit below a distant preacher, not just above zero.
    const samples = new Int16Array(160_000);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.round(900 * Math.sin(i / 6));
    }
    expect(rmsLevel(samples.buffer)).toBeGreaterThan(SILENCE_RMS);
  });

  it('tolerates a trailing odd byte', () => {
    expect(() => rmsLevel(new ArrayBuffer(9))).not.toThrow();
  });
});

describe('scoring against a hand-marked recording', () => {
  it('counts hits, misses and latency from the marked time', () => {
    const m = new LiveMetrics();
    m.recordChunk(
      chunk({ detections: [detection({ label: 'John 3:16', detectedAtMs: 12_000 })] })
    );

    const score = m.score([
      { label: 'John 3:16', spokenAtMs: 8_000 },
      { label: 'Romans 5:8', spokenAtMs: 40_000 },
    ]);

    expect(score.found).toBe(1);
    expect(score.missed.map((x) => x.label)).toEqual(['Romans 5:8']);
    expect(score.latencies).toEqual([4_000]);
  });

  it('does not count a repeat as a second hit', () => {
    const m = new LiveMetrics();
    m.recordChunk(chunk({ detections: [detection({ detectedAtMs: 5_000 })] }));
    m.recordChunk(
      chunk({ index: 1, detections: [detection({ chunkIndex: 1, detectedAtMs: 90_000 })] })
    );
    const score = m.score([{ label: 'John 3:16', spokenAtMs: 4_000 }]);
    expect(score.found).toBe(1);
    // Earliest sighting is the one that counts, so latency stays honest.
    expect(score.latencies).toEqual([1_000]);
  });

  it('separates hallucinations from genuine misparses', () => {
    // Both are false positives; only one is fixed by tuning the parser, so
    // §6 asks for them split rather than totalled.
    const m = new LiveMetrics();
    m.recordChunk(
      chunk({
        index: 0,
        rms: 0.2,
        detections: [detection({ chunkIndex: 0, label: 'Job 1:1' })],
      })
    );
    m.recordChunk(
      chunk({
        index: 1,
        rms: 0.001,
        detections: [detection({ chunkIndex: 1, label: 'Mark 1:1' })],
      })
    );

    const score = m.score([]);
    expect(score.falsePositives).toHaveLength(2);
    expect(score.hallucinationSuspects.map((d) => d.label)).toEqual(['Mark 1:1']);
  });

  it('tracks boundary and carry-over cases separately', () => {
    const m = new LiveMetrics();
    m.recordChunk(
      chunk({
        detections: [
          detection({ label: 'Romans 5:8', source: 'carry-over', tier: 'medium' }),
        ],
      })
    );

    const score = m.score([
      { label: 'Romans 5:8', spokenAtMs: 1_000, carryOver: true },
      { label: '2 Timothy 3:16', spokenAtMs: 2_000, boundary: true },
    ]);

    expect(score.carryOverExpected).toBe(1);
    expect(score.carryOverFound).toBe(1);
    expect(score.boundaryExpected).toBe(1);
    expect(score.boundaryFound).toBe(0);
  });
});

describe('report', () => {
  it('flags a run with no carry-over detections as invalid', () => {
    // The §4 tripwire: an unthreaded context produces a run whose other
    // numbers look plausible and mean nothing.
    const m = new LiveMetrics();
    m.recordChunk(chunk({ detections: [detection({ source: 'spoken-citation' })] }));
    m.end();
    expect(m.report()).toContain('INVALID');
  });

  it('does not flag a run that found carry-over references', () => {
    const m = new LiveMetrics();
    m.recordChunk(chunk({ detections: [detection({ source: 'carry-over' })] }));
    m.end();
    expect(m.report()).not.toContain('INVALID');
  });

  it('flags a transcriber slower than real time', () => {
    const m = new LiveMetrics();
    m.recordChunk(chunk({ audioMs: 10_000, transcribeMs: 11_000 }));
    m.end();
    expect(m.report()).toContain('cannot keep up');
  });

  it('prints the model and window config when set', () => {
    const m = new LiveMetrics();
    m.setConfig({
      modelId: 'base.en',
      windowMs: 10_000,
      hopMs: 5_000,
      promptMode: 'rolling',
    });
    m.end();
    expect(m.report()).toContain('config model base.en  window 10s hop 5s  prompt rolling');
  });

  it('names battery and thermal as uncollected rather than omitting them', () => {
    const m = new LiveMetrics();
    m.end();
    const report = m.report();
    expect(report).toContain('battery');
    expect(report).toContain('thermal');
  });

  it('reports recall against the bar when given ground truth', () => {
    const m = new LiveMetrics();
    m.recordChunk(chunk({ detections: [detection({ source: 'carry-over' })] }));
    m.end();
    const report = m.report([
      { label: 'John 3:16', spokenAtMs: 0 },
      { label: 'Romans 5:8', spokenAtMs: 0 },
      { label: 'Acts 2:38', spokenAtMs: 0 },
    ]);
    expect(report).toContain('recall 1/3');
    expect(report).toContain('below 80% bar');
  });

  it('counts dropped windows', () => {
    const m = new LiveMetrics();
    m.recordDropped();
    m.recordDropped();
    m.end();
    expect(m.report()).toContain('dropped 2');
  });
});
