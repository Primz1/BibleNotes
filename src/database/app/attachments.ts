import type { SQLiteDatabase } from 'expo-sqlite';

import { createId, now } from '@/src/utils/id';

export type AttachmentKind = 'audio' | 'image';

export type Attachment = {
  id: string;
  noteId: string;
  kind: AttachmentKind;
  localPath: string;
  remoteUrl: string | null;
  durationMs: number | null;
  transcript: string | null;
  transcribedAt: number | null;
  createdAt: number;
};

type AttachmentRow = {
  id: string;
  note_id: string;
  kind: string;
  local_path: string;
  remote_url: string | null;
  duration_ms: number | null;
  transcript: string | null;
  transcribed_at: number | null;
  created_at: number;
};

function mapAttachment(row: AttachmentRow): Attachment {
  return {
    id: row.id,
    noteId: row.note_id,
    kind: row.kind as AttachmentKind,
    localPath: row.local_path,
    remoteUrl: row.remote_url,
    durationMs: row.duration_ms,
    transcript: row.transcript,
    transcribedAt: row.transcribed_at,
    createdAt: row.created_at,
  };
}

export async function listAttachmentsForNote(
  db: SQLiteDatabase,
  noteId: string
): Promise<Attachment[]> {
  const rows = await db.getAllAsync<AttachmentRow>(
    `SELECT * FROM attachments WHERE note_id = ? ORDER BY created_at ASC`,
    [noteId]
  );
  return rows.map(mapAttachment);
}

export async function getAttachment(
  db: SQLiteDatabase,
  id: string
): Promise<Attachment | null> {
  const row = await db.getFirstAsync<AttachmentRow>(`SELECT * FROM attachments WHERE id = ?`, [
    id,
  ]);
  return row ? mapAttachment(row) : null;
}

export async function createAudioAttachment(
  db: SQLiteDatabase,
  input: {
    noteId: string;
    localPath: string;
    durationMs?: number | null;
  }
): Promise<Attachment> {
  const id = createId();
  const createdAt = now();
  await db.runAsync(
    `INSERT INTO attachments (
      id, note_id, kind, local_path, remote_url, duration_ms, transcript, transcribed_at, created_at
    ) VALUES (?, ?, 'audio', ?, NULL, ?, NULL, NULL, ?)`,
    [id, input.noteId, input.localPath, input.durationMs ?? null, createdAt]
  );
  return (await getAttachment(db, id))!;
}

export async function updateAttachmentTranscript(
  db: SQLiteDatabase,
  id: string,
  transcript: string
): Promise<Attachment | null> {
  await db.runAsync(
    `UPDATE attachments SET transcript = ?, transcribed_at = ? WHERE id = ?`,
    [transcript, now(), id]
  );
  return getAttachment(db, id);
}

export async function deleteAttachment(db: SQLiteDatabase, id: string): Promise<void> {
  await db.runAsync(`DELETE FROM attachments WHERE id = ?`, [id]);
}

/** Concatenate note document plain text with all attachment transcripts for FTS. */
export async function rebuildNotePlainText(
  db: SQLiteDatabase,
  noteId: string,
  documentPlainText: string
): Promise<string> {
  const rows = await db.getAllAsync<{ transcript: string | null }>(
    `SELECT transcript FROM attachments WHERE note_id = ? AND transcript IS NOT NULL AND transcript != ''`,
    [noteId]
  );
  const parts = [documentPlainText.trim()];
  for (const row of rows) {
    if (row.transcript?.trim()) parts.push(row.transcript.trim());
  }
  const plainText = parts.filter(Boolean).join('\n\n');
  await db.runAsync(`UPDATE notes SET plain_text = ?, updated_at = ? WHERE id = ?`, [
    plainText,
    now(),
    noteId,
  ]);
  return plainText;
}
