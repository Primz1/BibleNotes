import { Directory, File, FileMode, Paths } from 'expo-file-system';

import { RECORDINGS_SCRATCH_SEGMENTS } from '@/src/lib/storage/cacheManifest';
import {
  registerActiveRecording,
  unregisterActiveRecording,
} from '@/src/lib/storage/recordingRegistry';

/** Whisper-compatible capture: 16 kHz mono 16-bit PCM. */
export const SERMON_STREAM = {
  sampleRate: 16000,
  channels: 1,
  encoding: 'int16' as const,
};

function audioDir(): Directory {
  return new Directory(Paths.document, 'audio');
}

/**
 * Live-recording scratch lives in the manifest-owned cache directory so the
 * cleanup engine can find and evict orphaned captures. Do not write recording
 * scratch anywhere else (§1 "one owner for all cache paths").
 */
function cacheRecordingsDir(): Directory {
  return new Directory(Paths.cache, ...RECORDINGS_SCRATCH_SEGMENTS);
}

export function ensureAudioDir(): Directory {
  const dir = audioDir();
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += String.fromCharCode(bytes[offset + i] ?? 0);
  }
  return out;
}

/** Standard 44-byte PCM WAV header. */
export function createWavHeader(opts: {
  dataSize: number;
  sampleRate: number;
  channels: number;
  bitsPerSample?: number;
}): Uint8Array {
  const bitsPerSample = opts.bitsPerSample ?? 16;
  const blockAlign = opts.channels * (bitsPerSample / 8);
  const byteRate = opts.sampleRate * blockAlign;
  const header = new ArrayBuffer(44);
  const view = new DataView(header);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + opts.dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, opts.channels, true);
  view.setUint32(24, opts.sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeAscii(view, 36, 'data');
  view.setUint32(40, opts.dataSize, true);

  return new Uint8Array(header);
}

export function isLegacyCompressedAudioPath(uri: string): boolean {
  const lower = uri.toLowerCase().split('?')[0] ?? '';
  return lower.endsWith('.m4a') || lower.endsWith('.aac') || lower.endsWith('.mp3') || lower.endsWith('.3gp');
}

/** True if the file begins with a RIFF/WAVE header. */
export function fileLooksLikeWav(uri: string): boolean {
  try {
    const file = new File(uri);
    if (!file.exists) {
      const alt = new File(uri.replace(/^file:\/\//, ''));
      if (!alt.exists) return false;
      const bytes = alt.bytesSync();
      return bytes.byteLength >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE';
    }
    const bytes = file.bytesSync();
    return bytes.byteLength >= 12 && readAscii(bytes, 0, 4) === 'RIFF' && readAscii(bytes, 8, 4) === 'WAVE';
  } catch {
    return false;
  }
}

/**
 * Read PCM samples from a WAV file for whisper.rn `transcribeData`.
 * Returns a tightly packed ArrayBuffer of int16 samples (mono preferred).
 */
export function readWavPcm(uri: string): {
  pcm: ArrayBuffer;
  sampleRate: number;
  channels: number;
  durationMs: number;
} {
  const file = (() => {
    const primary = new File(uri);
    if (primary.exists) return primary;
    const alt = new File(uri.replace(/^file:\/\//, ''));
    if (alt.exists) return alt;
    throw new Error('Audio file not found.');
  })();

  const bytes = file.bytesSync();
  if (bytes.byteLength < 44) {
    throw new Error('Audio file is too small to be a WAV recording.');
  }
  if (readAscii(bytes, 0, 4) !== 'RIFF' || readAscii(bytes, 8, 4) !== 'WAVE') {
    throw new Error(
      'This recording isn’t Whisper-compatible. Delete it and record a new clip.'
    );
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 12;
  let sampleRate = 16000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readAscii(bytes, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const dataStart = offset + 8;
    if (chunkId === 'fmt ' && chunkSize >= 16) {
      const format = view.getUint16(dataStart, true);
      if (format !== 1) {
        throw new Error('Only PCM WAV is supported for transcription.');
      }
      channels = view.getUint16(dataStart + 2, true);
      sampleRate = view.getUint32(dataStart + 4, true);
      bitsPerSample = view.getUint16(dataStart + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = dataStart;
      dataSize = Math.min(chunkSize, bytes.byteLength - dataStart);
      break;
    }
    offset = dataStart + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('WAV file has no audio data.');
  }
  if (bitsPerSample !== 16) {
    throw new Error('WAV must be 16-bit PCM for Whisper.');
  }

  const pcmBytes = bytes.slice(dataOffset, dataOffset + dataSize);
  // Ensure a standalone ArrayBuffer (slice may be a view into a larger buffer).
  const pcm = pcmBytes.buffer.slice(
    pcmBytes.byteOffset,
    pcmBytes.byteOffset + pcmBytes.byteLength
  );
  const bytesPerSec = sampleRate * channels * 2;
  const durationMs = bytesPerSec > 0 ? Math.round((dataSize / bytesPerSec) * 1000) : 0;

  return { pcm, sampleRate, channels, durationMs };
}

/**
 * Incremental WAV writer for live PCM capture.
 * Writes a placeholder header, appends int16 PCM, then patches sizes on finalize.
 */
export class LiveWavWriter {
  private file: File;
  private handle: ReturnType<File['open']>;
  private dataSize = 0;
  private sampleRate: number;
  private channels: number;
  private closed = false;

  private constructor(
    file: File,
    handle: ReturnType<File['open']>,
    sampleRate: number,
    channels: number
  ) {
    this.file = file;
    this.handle = handle;
    this.sampleRate = sampleRate;
    this.channels = channels;
  }

  static create(sampleRate: number, channels = 1): LiveWavWriter {
    const dir = cacheRecordingsDir();
    if (!dir.exists) {
      dir.create({ intermediates: true, idempotent: true });
    }
    const file = new File(dir, `sermon-${Date.now()}.wav`);
    if (file.exists) file.delete();
    file.create();

    const handle = file.open(FileMode.ReadWrite);
    handle.writeBytes(createWavHeader({ dataSize: 0, sampleRate, channels }));
    // Pin this scratch file so a concurrent cleanup sweep never deletes an
    // in-progress recording.
    registerActiveRecording(file.uri);
    return new LiveWavWriter(file, handle, sampleRate, channels);
  }

  /** Update sample rate if hardware delivered a different rate than requested. */
  setSampleRate(sampleRate: number): void {
    if (sampleRate > 0) this.sampleRate = sampleRate;
  }

  append(pcm: Uint8Array): void {
    if (this.closed || pcm.byteLength === 0) return;
    this.handle.writeBytes(pcm);
    this.dataSize += pcm.byteLength;
  }

  finalize(): { uri: string; durationMs: number } {
    if (this.closed) {
      return { uri: this.file.uri, durationMs: 0 };
    }

    this.handle.offset = 0;
    this.handle.writeBytes(
      createWavHeader({
        dataSize: this.dataSize,
        sampleRate: this.sampleRate,
        channels: this.channels,
      })
    );
    this.handle.close();
    this.closed = true;

    const bytesPerSec = this.sampleRate * this.channels * 2;
    const durationMs =
      bytesPerSec > 0 ? Math.round((this.dataSize / bytesPerSec) * 1000) : 0;

    return { uri: this.file.uri, durationMs };
  }

  cancel(): void {
    if (this.closed) return;
    try {
      this.handle.close();
    } catch {
      // ignore
    }
    this.closed = true;
    unregisterActiveRecording(this.file.uri);
    try {
      if (this.file.exists) this.file.delete();
    } catch {
      // ignore
    }
  }

  get byteLength(): number {
    return this.dataSize;
  }
}

/** Move a recorder URI into `audio/{attachmentId}.wav` and return the file URI. */
export function persistRecordingFile(sourceUri: string, attachmentId: string): string {
  const dir = ensureAudioDir();
  const dest = new File(dir, `${attachmentId}.wav`);
  if (dest.exists) {
    dest.delete();
  }

  const source = new File(sourceUri);
  if (source.exists) {
    source.moveSync(dest, { overwrite: true });
    unregisterActiveRecording(sourceUri);
    return dest.uri;
  }

  // Some platforms hand back a bare path without file://
  const alt = new File(sourceUri.replace(/^file:\/\//, ''));
  if (alt.exists) {
    alt.copySync(dest, { overwrite: true });
    unregisterActiveRecording(sourceUri);
    return dest.uri;
  }

  throw new Error('Recording file not found after stop.');
}

export function attachmentFileUri(attachmentId: string): string {
  const wav = new File(audioDir(), `${attachmentId}.wav`);
  if (wav.exists) return wav.uri;
  // Legacy m4a recordings from before Whisper-compatible capture
  return new File(audioDir(), `${attachmentId}.m4a`).uri;
}

export function deleteAttachmentFile(localPath: string): void {
  try {
    const file = new File(localPath);
    if (file.exists) file.delete();
  } catch {
    // ignore missing files
  }
}
