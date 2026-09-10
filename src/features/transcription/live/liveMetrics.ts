/**
 * Phase 0 instrumentation.
 *
 * The gate in spec §6 is decided by numbers, not by whether the code runs, and
 * the spec is explicit that the actual figures get reported rather than a
 * pass/fail. This collects them.
 *
 * Two of the required metrics cannot be read from JS and are deliberately not
 * faked here: **battery drain** and **thermal state**. Those come from the
 * device (Android: `adb shell dumpsys batterystats` / `dumpsys thermalservice`,
 * or Battery Historian) across a run bracketed by `startedAt` and `endedAt`
 * below, and against the batch-mode control described in §6a. A report that
 * silently omits them has not cleared the gate.
 */

export type DetectionRecord = {
  chunkIndex: number;
  label: string;
  tier: 'high' | 'medium';
  source: 'spoken-citation' | 'carry-over' | 'quotation';
  /** False when the session ledger had already seen this reference. */
  admitted: boolean;
  /** Where in the captured audio the containing window began. */
  audioPosMs: number;
  /** Milliseconds from the start of capture to the detection landing. */
  detectedAtMs: number;
  /**
   * End-to-end latency as §6 defines it: from the audio being spoken to the
   * reference being known. Measured from the *start* of the window, so it is
   * the pessimistic reading — a reference spoken in the window's last second
   * will report worse than it was.
   */
  latencyMs: number;
};

export type ChunkRecord = {
  index: number;
  startMs: number;
  endMs: number;
  audioMs: number;
  partial: boolean;
  /** 0–1 peak and RMS, for separating silence from speech. */
  peak: number;
  rms: number;
  transcribeMs: number;
  scanMs: number;
  text: string;
  wordCount: number;
  /** Depth of the transcription queue when this chunk was enqueued. */
  queueDepth: number;
  modelReloaded: boolean;
  error?: string;
  detections: DetectionRecord[];
};

/**
 * Below this RMS a window is treated as effectively silent. Whisper Tiny on a
 * near-silent window is a known hallucination source — it emits "Thank you.",
 * "Bye.", or a repeat of the prompt vocabulary — so text coming out of one is
 * the signal that separates a genuine misparse from a decoder artefact, which
 * is the split §6 asks for. Different causes, different fixes: misparse means
 * tuning the parser, hallucination means VAD.
 */
export const SILENCE_RMS = 0.012;

export type ExpectedReference = {
  /** Canonical label, e.g. "Romans 5:8". */
  label: string;
  /** Where it was spoken, from the hand-marked recording. */
  spokenAtMs: number;
  /** Set for references deliberately spoken across a window boundary. */
  boundary?: boolean;
  /** Set for references relying on a book named much earlier. */
  carryOver?: boolean;
};

export type Score = {
  expected: number;
  found: number;
  missed: ExpectedReference[];
  /** Detected but not in the hand-marked list. */
  falsePositives: DetectionRecord[];
  /** False positives from windows that were effectively silent. */
  hallucinationSuspects: DetectionRecord[];
  boundaryExpected: number;
  boundaryFound: number;
  carryOverExpected: number;
  carryOverFound: number;
  latencies: number[];
};

export class LiveMetrics {
  readonly startedAt = Date.now();
  endedAt: number | null = null;
  private readonly chunks: ChunkRecord[] = [];
  private reloads = 0;
  private dropped = 0;
  private config: {
    modelId: string;
    windowMs: number;
    hopMs: number;
    promptMode: string;
  } | null = null;

  /** Record the knobs this run used, so A/B comparisons stay honest. */
  setConfig(config: {
    modelId: string;
    windowMs: number;
    hopMs: number;
    promptMode: string;
  }): void {
    this.config = config;
  }

  recordChunk(chunk: ChunkRecord): void {
    this.chunks.push(chunk);
    if (chunk.modelReloaded) this.reloads++;
  }

  /** A window discarded because transcription could not keep up. */
  recordDropped(): void {
    this.dropped++;
  }

  end(): void {
    this.endedAt = Date.now();
  }

  get all(): readonly ChunkRecord[] {
    return this.chunks;
  }

  get detections(): DetectionRecord[] {
    return this.chunks.flatMap((c) => c.detections);
  }

  /**
   * Score against a hand-marked recording.
   *
   * Matching is by label, taking the earliest detection of each — a repeat is
   * not a second hit.
   */
  score(expected: ExpectedReference[]): Score {
    const detections = this.detections;
    const byLabel = new Map<string, DetectionRecord>();
    for (const d of detections) {
      const prior = byLabel.get(d.label);
      if (!prior || d.detectedAtMs < prior.detectedAtMs) byLabel.set(d.label, d);
    }

    const missed: ExpectedReference[] = [];
    const latencies: number[] = [];
    let boundaryFound = 0;
    let carryOverFound = 0;

    for (const want of expected) {
      const hit = byLabel.get(want.label);
      if (!hit) {
        missed.push(want);
        continue;
      }
      // Latency against the hand-marked time is the honest figure; the
      // window-relative one in the record is a fallback for unmarked runs.
      latencies.push(Math.max(0, hit.detectedAtMs - want.spokenAtMs));
      if (want.boundary) boundaryFound++;
      if (want.carryOver) carryOverFound++;
    }

    const wanted = new Set(expected.map((e) => e.label));
    const falsePositives = [...byLabel.values()].filter((d) => !wanted.has(d.label));
    const silentChunks = new Set(
      this.chunks.filter((c) => c.rms < SILENCE_RMS).map((c) => c.index)
    );

    return {
      expected: expected.length,
      found: expected.length - missed.length,
      missed,
      falsePositives,
      hallucinationSuspects: falsePositives.filter((d) => silentChunks.has(d.chunkIndex)),
      boundaryExpected: expected.filter((e) => e.boundary).length,
      boundaryFound,
      carryOverExpected: expected.filter((e) => e.carryOver).length,
      carryOverFound,
      latencies,
    };
  }

  /**
   * The §6 report. `expected` is optional so an unmarked exploratory run still
   * produces throughput and cost figures.
   */
  report(expected?: ExpectedReference[]): string {
    const lines: string[] = [];
    const chunks = this.chunks;
    const ok = chunks.filter((c) => !c.error);
    const audioMs = chunks.reduce((n, c) => n + c.audioMs, 0);
    const wallMs = (this.endedAt ?? Date.now()) - this.startedAt;
    const transcribe = ok.map((c) => c.transcribeMs);
    const detections = this.detections;
    const admitted = detections.filter((d) => d.admitted);
    const carryOver = admitted.filter((d) => d.source === 'carry-over');

    lines.push('LIVE VERSE DETECTION — PHASE 0');
    if (this.config) {
      lines.push(
        `config model ${this.config.modelId}  window ${(this.config.windowMs / 1000).toFixed(0)}s ` +
          `hop ${(this.config.hopMs / 1000).toFixed(0)}s  prompt ${this.config.promptMode}`
      );
    }
    lines.push(`run ${fmtMs(wallMs)} wall, ${fmtMs(audioMs)} audio, ${chunks.length} chunks`);
    lines.push('');

    lines.push('THROUGHPUT');
    lines.push(`  transcribe  p50 ${pct(transcribe, 50)} ms  p90 ${pct(transcribe, 90)} ms  max ${max(transcribe)} ms`);
    lines.push(`  scan        p50 ${pct(ok.map((c) => c.scanMs), 50)} ms  p90 ${pct(ok.map((c) => c.scanMs), 90)} ms`);
    // Above 1.0 the transcriber is slower than the audio it consumes and the
    // queue grows without bound — the feature cannot work at this window size.
    const rtf = audioMs > 0 ? transcribe.reduce((a, b) => a + b, 0) / audioMs : 0;
    lines.push(`  realtime factor ${rtf.toFixed(2)}${rtf >= 1 ? '  ** cannot keep up **' : ''}`);
    lines.push(`  max queue depth ${max(chunks.map((c) => c.queueDepth))}, dropped ${this.dropped}`);
    lines.push(`  model reloads mid-session ${this.reloads}`);
    const errors = chunks.filter((c) => c.error);
    if (errors.length) {
      lines.push(`  errors ${errors.length}: ${errors[0].error}`);
    }
    lines.push('');

    lines.push('DETECTION');
    lines.push(`  ${admitted.length} admitted, ${detections.length - admitted.length} duplicates suppressed`);
    lines.push(`  high ${admitted.filter((d) => d.tier === 'high').length}, medium ${admitted.filter((d) => d.tier === 'medium').length}`);
    // The tripwire for spec §4. Carry-over is where every medium-tier
    // detection comes from; a zero here across a real sermon means the
    // context was never threaded and the run's other numbers are meaningless.
    lines.push(`  carry-over ${carryOver.length}${carryOver.length === 0 ? '  ** none — §4 context not threaded? run is INVALID **' : ''}`);
    // Window-relative latency, so an unmarked run still yields a reading.
    // Measured from the START of the window the reference was found in, which
    // is the pessimistic end: a verse spoken in the window's last second
    // reports up to a full window worse than it was. Good enough to see
    // whether the 8s bar is in reach before anyone hand-marks a recording.
    const lat = admitted.map((d) => d.latencyMs);
    lines.push(
      `  latency from window start  p50 ${pct(lat, 50)} ms  p90 ${pct(lat, 90)} ms  max ${max(lat)} ms`
    );
    const silent = chunks.filter((c) => c.rms < SILENCE_RMS);
    const talkativeSilence = silent.filter((c) => c.wordCount > 0);
    lines.push(`  silent windows ${silent.length}, of which ${talkativeSilence.length} produced text (hallucination candidates)`);
    lines.push('');

    if (expected?.length) {
      const s = this.score(expected);
      const recall = s.expected > 0 ? (s.found / s.expected) * 100 : 0;
      lines.push('AGAINST HAND-MARKED RECORDING');
      lines.push(`  recall ${s.found}/${s.expected} (${recall.toFixed(0)}%)${recall < 80 ? '  ** below 80% bar **' : ''}`);
      lines.push(`  latency p50 ${pct(s.latencies, 50)} ms  p90 ${pct(s.latencies, 90)} ms  max ${max(s.latencies)} ms`);
      const overBar = s.latencies.filter((l) => l > 8000).length;
      lines.push(`  over the 8s bar: ${overBar}/${s.latencies.length}`);
      if (s.boundaryExpected) {
        const loss = ((s.boundaryExpected - s.boundaryFound) / s.boundaryExpected) * 100;
        lines.push(`  boundary ${s.boundaryFound}/${s.boundaryExpected}, loss ${loss.toFixed(0)}%${loss > 10 ? '  ** above 10% bar **' : ''}`);
      }
      if (s.carryOverExpected) {
        lines.push(`  carry-over ${s.carryOverFound}/${s.carryOverExpected}`);
      }
      lines.push(`  false positives ${s.falsePositives.length}, of which ${s.hallucinationSuspects.length} from silent windows`);
      if (s.missed.length) {
        lines.push(`  missed: ${s.missed.map((m) => m.label).join(', ')}`);
      }
      lines.push('');
    }

    lines.push('NOT MEASURED HERE — collect from the device (§6a)');
    lines.push('  battery drain, live session vs. batch-mode control on the same audio');
    lines.push('  thermal state / throttling across the run');
    lines.push(`  bracket: ${new Date(this.startedAt).toISOString()} → ${new Date(this.endedAt ?? Date.now()).toISOString()}`);

    return lines.join('\n');
  }

  /** Raw records, for writing to a file or pasting into the gate report. */
  toJSON(): object {
    return {
      startedAt: this.startedAt,
      endedAt: this.endedAt,
      config: this.config,
      reloads: this.reloads,
      dropped: this.dropped,
      chunks: this.chunks,
    };
  }
}

/**
 * RMS of an int16 window, 0–1.
 *
 * Peak is what the live waveform uses, but it is the wrong instrument here:
 * one cough or a chair scrape makes a silent window read as loud. RMS
 * reflects sustained energy, which is what "was anyone actually speaking"
 * means.
 *
 * Every sample is read, deliberately. `peakLevel` subsamples because it runs
 * on every capture buffer, ~18 times a second; this runs once per window,
 * every eight seconds, so 160,000 iterations are free. Subsampling here would
 * also be actively wrong: at a stride of 78, a single sampled transient would
 * carry 78× its true weight and could lift a silent window over the speech
 * threshold — turning a decoder hallucination into an apparent misparse and
 * corrupting the one split §6 needs.
 */
export function rmsLevel(pcm: ArrayBuffer): number {
  const usableBytes = pcm.byteLength - (pcm.byteLength % 2);
  if (usableBytes <= 0) return 0;
  const samples = new Int16Array(pcm, 0, usableBytes / 2);
  if (samples.length === 0) return 0;

  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] / 32768;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / samples.length));
}

function pct(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const i = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Math.round(sorted[i]);
}

function max(values: number[]): number {
  return values.length ? Math.round(Math.max(...values)) : 0;
}

function fmtMs(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s`;
}
