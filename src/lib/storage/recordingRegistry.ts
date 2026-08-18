/**
 * In-progress recording registry. A running capture's scratch WAV is off-limits
 * to cleanup until it finishes — this is the second half of the audio safety
 * gate (the first being the `attachments` table cross-check).
 *
 * `LiveWavWriter` registers on create and unregisters on finalize/cancel.
 */
import { audioKeys } from '@/src/lib/storage/cacheManifest';

const active = new Set<string>();

export function registerActiveRecording(uri: string): void {
  if (uri) active.add(uri);
}

export function unregisterActiveRecording(uri: string): void {
  if (uri) active.delete(uri);
}

export function hasActiveRecordings(): boolean {
  return active.size > 0;
}

/** Normalized key variants (full path, basename, id) for every in-progress file. */
export function activeRecordingKeys(): Set<string> {
  const keys = new Set<string>();
  for (const uri of active) {
    for (const key of audioKeys(uri)) keys.add(key);
  }
  return keys;
}
