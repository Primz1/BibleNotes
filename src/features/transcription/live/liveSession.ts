import type { SQLiteDatabase } from 'expo-sqlite';
import * as Sentry from '@sentry/react-native';

import {
  scanChunkReferences,
  type DetectedReference,
} from '@/src/features/transcription/detectReferences';
import type { CarryOverContext } from '@/src/features/transcription/scanTranscript';
import {
  holdWhisperModel,
  releaseWhisperHold,
  transcribePcmChunk,
} from '@/src/features/transcription/whisper';
import type { WhisperModelId } from '@/src/features/transcription/whisperModels';
import { peakLevel } from '@/src/features/transcription/audioLevel';
import { stitchChunk, trailingWords } from './boundaryText';
import { liveChunkParamsFor } from './liveChunkParams';
import { LiveMetrics, rmsLevel, type ChunkRecord } from './liveMetrics';
import type { LivePromptMode } from './livePrompt';
import { PcmChunker, type PcmChunk } from './pcmChunker';
import { ReferenceLedger, type LedgerEntry } from './referenceLedger';

/**
 * The Phase 0 loop: capture → window → transcribe → detect, instrumented.
 *
 * **This deliberately does not touch the note.** Spec §6 gates insertion (§3),
 * the UI (§5) and the two product decisions (§11) behind the feasibility
 * numbers, so this stage only reports what it found. Wiring it into the editor
 * before the gate clears is the "since it's mostly done" shortcut the do-not
 * list forbids.
 *
 * Everything here runs off the capture path: `pushPcm` appends and returns, and
 * the pump drains asynchronously. Audio capture must never wait on Whisper.
 */

/**
 * Windows allowed to wait before the oldest is dropped.
 *
 * If transcription is slower than real time the queue grows without bound and
 * detections fall further behind the sermon with every window — better to
 * drop, and to have Phase 0 report the drop count, than to report a latency
 * figure that is really an unbounded backlog.
 */
const MAX_QUEUE = 3;

/**
 * Chunk failures reported to Sentry before the session goes quiet.
 *
 * Whatever breaks a window — a missing model, a released context — breaks
 * every window after it, and a 45-minute sermon is ~340 of them. Reporting
 * each one would bury the signal and spend the user's Sentry quota on one
 * fault. The count still reaches the Phase 0 report in full.
 */
const MAX_REPORTED_ERRORS = 3;

export type LiveDetection = {
  reference: DetectedReference;
  entry: LedgerEntry;
  chunkIndex: number;
  latencyMs: number;
};

export type LiveSessionOptions = {
  bibleDb: SQLiteDatabase;
  translation: string;
  modelId?: WhisperModelId;
  windowMs?: number;
  hopMs?: number;
  /**
   * `rolling` feeds the previous window's text into Whisper's prompt for
   * continuity; `static` keeps the vocabulary-only prompt as an A/B control.
   */
  promptMode?: LivePromptMode;
  /** Fired for first sightings only; duplicates are counted, not emitted. */
  onDetection?: (detection: LiveDetection) => void;
  onChunk?: (record: ChunkRecord) => void;
};

export class LiveSession {
  readonly metrics = new LiveMetrics();
  readonly ledger = new ReferenceLedger();

  private readonly chunker: PcmChunker;
  private readonly opts: LiveSessionOptions;
  private readonly modelId: WhisperModelId;
  private readonly promptMode: LivePromptMode;
  private readonly windowMs: number;
  private readonly hopMs: number;
  private readonly queue: PcmChunk[] = [];

  /** Book/chapter still in force, threaded window to window (spec §4). */
  private context: CarryOverContext | null = null;
  /** Tail of the previous window's text, to heal a split reference. */
  private tail = '';
  /** Full prior window text for the rolling Whisper prompt. */
  private previousText = '';

  /**
   * Zero for every time this session reports.
   *
   * Both `chunk.startMs` (derived from bytes appended) and `detectedAtMs` are
   * relative to this instant, so latency between them is exact. Note that the
   * session is constructed a little after capture begins — the Bible database
   * has to open first — so hand-marked times for §6 scoring should be taken
   * from when live detection starts, not from the first frame of audio.
   */
  private startedAtWall = Date.now();
  private pumping = false;
  private reportedErrors = 0;
  private stopped = false;
  /** Resolves when the queue is empty and nothing is in flight. */
  private drain: Promise<void> = Promise.resolve();

  constructor(opts: LiveSessionOptions) {
    this.opts = opts;
    this.modelId = opts.modelId ?? 'base.en';
    this.promptMode = opts.promptMode ?? 'rolling';
    const preset = liveChunkParamsFor(this.modelId);
    this.windowMs = opts.windowMs ?? preset.windowMs;
    this.hopMs = opts.hopMs ?? preset.hopMs;
    this.chunker = new PcmChunker({
      windowMs: this.windowMs,
      hopMs: this.hopMs,
    });
    this.metrics.setConfig({
      modelId: this.modelId,
      windowMs: this.windowMs,
      hopMs: this.hopMs,
      promptMode: this.promptMode,
    });
    // Held for the life of the session, not per window: the gaps between
    // windows are what memory pressure mistook for "idle", and the reload it
    // triggered cost 19.7s mid-recording.
    holdWhisperModel();
  }

  /**
   * Feed captured PCM. Called from the audio buffer callback, so it must stay
   * cheap and must not throw — a failure here would take down the recording.
   */
  pushPcm(bytes: Uint8Array): void {
    if (this.stopped) return;
    try {
      this.chunker.append(bytes);
      const ready = this.chunker.take();
      if (ready.length === 0) return;
      for (const chunk of ready) this.enqueue(chunk);
      void this.pump();
    } catch (e) {
      Sentry.captureException(e);
    }
  }

  /**
   * Finish: cut the trailing window, drain the queue, and release the native
   * context cleanly so the stop-time full transcription can take it without
   * hitting "Context is already transcribing".
   */
  async stop(): Promise<LiveMetrics> {
    if (this.stopped) return this.metrics;
    this.stopped = true;
    try {
      const last = this.chunker.flush();
      if (last) {
        this.queue.push(last);
        void this.pump();
      }
      await this.drain;
    } catch (e) {
      Sentry.captureException(e);
    } finally {
      this.chunker.reset();
      this.metrics.end();
      // Hand the model back: the stop-time pass over the whole recording wants
      // it, and after that it should be free to unload on the normal timer.
      releaseWhisperHold();
    }
    return this.metrics;
  }

  private enqueue(chunk: PcmChunk): void {
    this.queue.push(chunk);
    while (this.queue.length > MAX_QUEUE) {
      this.queue.shift();
      this.metrics.recordDropped();
    }
  }

  private pump(): Promise<void> {
    if (this.pumping) return this.drain;
    this.pumping = true;
    this.drain = (async () => {
      try {
        // One at a time, always: whisper.rn holds a single native context.
        while (this.queue.length > 0) {
          const chunk = this.queue.shift()!;
          await this.process(chunk, this.queue.length);
        }
      } finally {
        this.pumping = false;
      }
    })();
    return this.drain;
  }

  private async process(chunk: PcmChunk, queueDepth: number): Promise<void> {
    const record: ChunkRecord = {
      index: chunk.index,
      startMs: chunk.startMs,
      endMs: chunk.endMs,
      audioMs: chunk.endMs - chunk.startMs,
      partial: chunk.partial,
      peak: peakLevel(chunk.pcm),
      rms: rmsLevel(chunk.pcm),
      transcribeMs: 0,
      scanMs: 0,
      text: '',
      wordCount: 0,
      queueDepth,
      modelReloaded: false,
      detections: [],
    };

    try {
      const spoken = await transcribePcmChunk(chunk.pcm, {
        modelId: this.modelId,
        previousText: this.previousText,
        promptMode: this.promptMode,
      });
      record.transcribeMs = spoken.transcribeMs;
      record.modelReloaded = spoken.modelReloaded;
      record.text = spoken.text;
      record.wordCount = spoken.text ? spoken.text.split(/\s+/).filter(Boolean).length : 0;
      // Always advance: an empty window still clears prior text so a
      // hallucination cannot linger into the next prompt.
      this.previousText = spoken.text;

      if (spoken.text) {
        const scanStart = Date.now();
        // Heal a reference split across the boundary, then continue the
        // carry-over walk from where the last window left off.
        const stitched = stitchChunk(this.tail, spoken.text);
        const result = await scanChunkReferences(
          this.opts.bibleDb,
          stitched.text,
          this.opts.translation,
          this.context
        );
        record.scanMs = Date.now() - scanStart;
        this.context = result.context;
        this.tail = trailingWords(spoken.text);

        const detectedAtMs = Date.now() - this.startedAtWall;
        for (const reference of result.references) {
          const admission = this.ledger.admit(reference, chunk.index, detectedAtMs);
          const latencyMs = Math.max(0, detectedAtMs - chunk.startMs);
          record.detections.push({
            chunkIndex: chunk.index,
            label: reference.label,
            tier: reference.tier,
            source: reference.source,
            admitted: admission.admitted,
            audioPosMs: chunk.startMs,
            detectedAtMs,
            latencyMs,
          });
          if (admission.admitted) {
            this.opts.onDetection?.({
              reference,
              entry: admission.entry,
              chunkIndex: chunk.index,
              latencyMs,
            });
          }
        }
      }
    } catch (e) {
      record.error = e instanceof Error ? e.message : String(e);
      // A failed window must not end the session — the sermon is still going.
      if (this.reportedErrors < MAX_REPORTED_ERRORS) {
        this.reportedErrors++;
        Sentry.captureException(e);
      }
    }

    this.metrics.recordChunk(record);
    this.opts.onChunk?.(record);
  }
}
