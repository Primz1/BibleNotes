import { getAppDb } from '@/src/database';
import { createAudioAttachment } from '@/src/database/app/attachments';
import { persistRecordingFile } from '@/src/features/transcription/audioFiles';
import type { PendingRecording } from '@/src/features/transcription/recorderStore';

/**
 * Move a finished capture into permanent storage and record it on the note.
 *
 * Lifted out of `SermonAudioPanel` so the recorder host can call it directly.
 * The panel is unmounted whenever the split shows Bible or Study, and a
 * recording stopped in that state still has to be saved.
 */
export async function saveRecordingToNote(
  noteId: string,
  uri: string,
  durationMs?: number
): Promise<PendingRecording> {
  const db = await getAppDb();
  const stub = await createAudioAttachment(db, {
    noteId,
    localPath: uri,
    durationMs: durationMs ?? null,
  });
  const localPath = persistRecordingFile(uri, stub.id);
  await db.runAsync(`UPDATE attachments SET local_path = ? WHERE id = ?`, [
    localPath,
    stub.id,
  ]);
  return { noteId, attachmentId: stub.id, localPath };
}
