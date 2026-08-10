import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import * as Sentry from '@sentry/react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { getAppDb } from '@/src/database';
import {
  createAudioAttachment,
  deleteAttachment,
  listAttachmentsForNote,
  rebuildNotePlainText,
  updateAttachmentTranscript,
  type Attachment,
} from '@/src/database/app/attachments';
import { insertNoteReference } from '@/src/database/app/references';
import { getBibleDb } from '@/src/database/bible';
import { useBibleStore } from '@/src/features/bible/store';
import { AudioRecorder } from '@/src/features/notes/AudioRecorder';
import { DetectedReferencesStrip } from '@/src/features/transcription/DetectedReferencesStrip';
import { TranscriptionProgressBar } from '@/src/features/transcription/TranscriptionProgress';
import {
  extractScriptureFromTranscript,
  type DetectedReference,
} from '@/src/features/transcription/extractScripture';
import {
  deleteAttachmentFile,
  fileLooksLikeWav,
  isLegacyCompressedAudioPath,
  persistRecordingFile,
} from '@/src/features/transcription/audioFiles';
import {
  isWhisperNativeAvailable,
  transcribeAudioFile,
  type TranscribeProgress,
} from '@/src/features/transcription/whisper';
import { useSettingsStore } from '@/src/features/settings/store';
import type { EditorDocument, ParagraphBlock } from '@/src/types/blocks';
import { createBlockId } from '@/src/types/blocks';
import { documentToPlainText } from '@/src/utils/plainText';
import { userFacingError } from '@/src/utils/userFacingError';
import { useTheme } from '@/src/theme/ThemeProvider';
import { fonts, space } from '@/src/theme/tokens';

type Props = {
  noteId: string;
  document: EditorDocument;
  onDocumentChange: (doc: EditorDocument) => void;
};

type Sheet =
  | { kind: 'notice'; title: string; message: string }
  | { kind: 'menu'; att: Attachment }
  | { kind: 'delete'; att: Attachment }
  | { kind: 'transcript'; att: Attachment }
  | null;

/** Split transcript into paragraph blocks (blank-line aware). */
function transcriptToParagraphBlocks(text: string): ParagraphBlock[] {
  const chunks = text
    .replace(/\r\n/g, '\n')
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n/g, ' ').trim())
    .filter(Boolean);
  const parts = chunks.length > 0 ? chunks : [text.trim()].filter(Boolean);
  return parts.map((t) => ({
    id: createBlockId(),
    type: 'paragraph' as const,
    text: t,
  }));
}

function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms < 0) return '';
  const s = Math.round(ms / 1000);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function playbackUri(localPath: string): string {
  return localPath.startsWith('file://') ? localPath : `file://${localPath}`;
}

export function SermonAudioPanel({ noteId, document, onDocumentChange }: Props) {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const translation = useBibleStore((s) => s.translation);
  const whisperModel = useSettingsStore((s) => s.whisperModel);

  const documentRef = useRef(document);
  documentRef.current = document;

  const playerRef = useRef<AudioPlayer | null>(null);
  const playingIdRef = useRef<string | null>(null);

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [progress, setProgress] = useState<TranscribeProgress | null>(null);
  const [detected, setDetected] = useState<DetectedReference[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const showNotice = useCallback((title: string, message: string) => {
    setSheet({ kind: 'notice', title, message });
  }, []);

  const closeSheet = useCallback(() => setSheet(null), []);

  const stopPlayback = useCallback(() => {
    const player = playerRef.current;
    playerRef.current = null;
    playingIdRef.current = null;
    setPlayingId(null);
    if (!player) return;
    try {
      player.pause();
    } catch {
      // ignore
    }
    try {
      player.remove();
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPlayback();
    };
  }, [stopPlayback]);

  const reload = useCallback(async () => {
    const db = await getAppDb();
    setAttachments(await listAttachmentsForNote(db, noteId));
  }, [noteId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const appendBlocks = useCallback(
    (blocks: EditorDocument['blocks']) => {
      const doc = documentRef.current;
      onDocumentChange({ ...doc, blocks: [...doc.blocks, ...blocks] });
    },
    [onDocumentChange]
  );

  const playAttachment = useCallback(
    async (att: Attachment) => {
      try {
        if (playingIdRef.current === att.id) {
          stopPlayback();
          return;
        }
        stopPlayback();
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
        const player = createAudioPlayer(playbackUri(att.localPath));
        playerRef.current = player;
        playingIdRef.current = att.id;
        setPlayingId(att.id);
        const sub = player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) {
            sub.remove();
            if (playingIdRef.current === att.id) stopPlayback();
          }
        });
        player.play();
      } catch (e) {
        stopPlayback();
        Sentry.captureException(e);
        showNotice('Playback', userFacingError(e, 'Couldn’t play this recording.'));
      }
    },
    [showNotice, stopPlayback]
  );

  const onSaved = async (uri: string, durationMs?: number) => {
    try {
      if (__DEV__) console.log('[sermon-audio] saved recording', uri);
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
      if (__DEV__) console.log('[sermon-audio] persisted', localPath);

      // Recordings live in the Audio pane / attachments list only — not as note blocks.
      await reload();

      if (!fileLooksLikeWav(localPath)) {
        // Critical failure only — sheet dismisses via Cancel / tap outside / Android back
        showNotice(
          'Recording failed',
          'That clip didn’t save correctly. Delete it and try recording again.'
        );
        return;
      }

      if (isWhisperNativeAvailable()) {
        void runTranscribe(stub.id, localPath);
      }
    } catch (e) {
      Sentry.captureException(e);
      showNotice('Audio', userFacingError(e, 'Couldn’t save the recording.'));
    }
  };

  const removeAttachment = async (att: Attachment) => {
    try {
      if (playingIdRef.current === att.id) stopPlayback();
      const db = await getAppDb();
      deleteAttachmentFile(att.localPath);
      await deleteAttachment(db, att.id);
      const doc = documentRef.current;
      onDocumentChange({
        ...doc,
        blocks: doc.blocks.filter(
          (b) => !(b.type === 'audio' && b.attachmentId === att.id)
        ),
      });
      await reload();
    } catch (e) {
      Sentry.captureException(e);
      showNotice('Audio', userFacingError(e, 'Couldn’t delete the recording.'));
    }
  };

  const runTranscribe = async (attachmentId: string, localPath: string) => {
    if (Platform.OS === 'web') {
      showNotice('Transcription', 'On-device transcription isn’t available on web.');
      return;
    }
    if (!isWhisperNativeAvailable()) {
      showNotice(
        'Dev build required',
        'Transcription needs the Church Notes development build on your phone. Expo Go can’t run it.'
      );
      return;
    }
    if (isLegacyCompressedAudioPath(localPath)) {
      showNotice(
        'Re-record needed',
        'This clip was saved in an old format. Delete it, then tap Record for a new one.'
      );
      return;
    }

    setBusyId(attachmentId);
    setProgress({ phase: 'checking', progress: 0, message: 'Preparing…' });
    try {
      const text = await transcribeAudioFile(localPath, {
        modelId: whisperModel,
        onProgress: setProgress,
      });
      if (!text) {
        // Silent — row still shows “Not transcribed yet”; no blocking chatter sheet
        return;
      }

      const db = await getAppDb();
      await updateAttachmentTranscript(db, attachmentId, text);
      // Keep on attachment; user reviews full text and can Add to note from the sheet.
      await rebuildNotePlainText(db, noteId, documentToPlainText(documentRef.current));

      const bibleDb = await getBibleDb();
      const refs = await extractScriptureFromTranscript(bibleDb, text, translation);
      setDetected(refs);
      await reload();
      const updated = (await listAttachmentsForNote(db, noteId)).find((a) => a.id === attachmentId);
      if (updated?.transcript) {
        setSheet({ kind: 'transcript', att: updated });
      }
    } catch (e) {
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      showNotice(
        'Transcription failed',
        userFacingError(e, 'Couldn’t finish transcription. Try again.')
      );
      setProgress({
        phase: 'error',
        progress: 0,
        message: 'Failed',
      });
    } finally {
      setBusyId(null);
      setTimeout(() => setProgress(null), 800);
    }
  };

  const findVerses = async (att: Attachment) => {
    if (!att.transcript) return;
    const bibleDb = await getBibleDb();
    const refs = await extractScriptureFromTranscript(bibleDb, att.transcript, translation);
    setDetected(refs);
  };

  const addTranscriptToNote = useCallback(
    (att: Attachment) => {
      if (!att.transcript?.trim()) return;
      appendBlocks(transcriptToParagraphBlocks(att.transcript));
    },
    [appendBlocks]
  );

  const openMenu = (att: Attachment) => {
    setSheet({ kind: 'menu', att });
  };

  const openTranscript = (att: Attachment) => {
    if (!att.transcript) return;
    setSheet({ kind: 'transcript', att });
  };

  const primaryTap = (att: Attachment) => {
    if (playingId === att.id) {
      stopPlayback();
      return;
    }
    const legacy = isLegacyCompressedAudioPath(att.localPath);
    if (legacy) {
      setSheet({ kind: 'delete', att });
      return;
    }
    if (busyId === att.id) return;
    if (!att.transcript) {
      void runTranscribe(att.id, att.localPath);
      return;
    }
    openTranscript(att);
  };

  const menuActionsFor = (att: Attachment): ActionSheetItem[] => {
    const legacy = isLegacyCompressedAudioPath(att.localPath);
    const isPlaying = playingId === att.id;
    const actions: ActionSheetItem[] = [
      {
        label: isPlaying ? 'Stop' : 'Play',
        onPress: () => void playAttachment(att),
      },
    ];

    if (legacy) {
      actions.push({
        label: 'Transcribe',
        muted: true,
        onPress: () =>
          showNotice(
            'Re-record needed',
            'This clip was saved in an old format. Delete it, then tap Record for a new one.'
          ),
      });
    } else {
      actions.push({
        label: att.transcript ? 'Re-transcribe' : 'Transcribe',
        onPress: () => void runTranscribe(att.id, att.localPath),
      });
      if (att.transcript) {
        actions.push({
          label: 'View transcript',
          onPress: () => openTranscript(att),
        });
        actions.push({
          label: 'Add transcript to note',
          onPress: () => addTranscriptToNote(att),
        });
        actions.push({
          label: 'Find verses',
          onPress: () => void findVerses(att),
        });
      }
    }

    actions.push({
      label: 'Delete',
      destructive: true,
      onPress: () => setSheet({ kind: 'delete', att }),
    });

    return actions;
  };

  const insertRef = async (item: DetectedReference) => {
    const db = await getAppDb();
    await insertNoteReference(db, {
      noteId,
      bookId: item.bookId,
      chapter: item.chapter,
      verseStart: item.verseStart,
      verseEnd: item.verseEnd,
      translation,
    });
    appendBlocks([
      {
        id: createBlockId(),
        type: 'scripture',
        refId: createBlockId(),
        label: item.label,
      },
    ]);
    setDetected((prev) => prev.filter((d) => d.id !== item.id));
  };

  const menuAtt = sheet?.kind === 'menu' ? sheet.att : null;
  const deleteAtt = sheet?.kind === 'delete' ? sheet.att : null;
  const transcriptAtt = sheet?.kind === 'transcript' ? sheet.att : null;

  return (
    <View style={styles.wrap}>
      <AudioRecorder
        canStart={
          !attachments.some(
            (a) => !a.transcript && !isLegacyCompressedAudioPath(a.localPath)
          )
        }
        onSaved={(uri, durationMs) => void onSaved(uri, durationMs)}
      />

      {progress && progress.phase !== 'done' && progress.phase !== 'error' ? (
        <TranscriptionProgressBar progress={progress} />
      ) : null}

      {attachments.map((att) => {
        const legacy = isLegacyCompressedAudioPath(att.localPath);
        const isPlaying = playingId === att.id;
        const isBusy = busyId === att.id;
        return (
          <Pressable
            key={att.id}
            onPress={() => primaryTap(att)}
            onLongPress={() => openMenu(att)}
            delayLongPress={280}
            style={({ pressed }) => [
              styles.attRow,
              { opacity: pressed ? 0.72 : 1 },
            ]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 13 }}>
                Recording{att.durationMs ? ` · ${formatDuration(att.durationMs)}` : ''}
                {legacy ? ' · old format' : ''}
                {isPlaying ? ' · Playing…' : ''}
              </Text>
              <Text
                style={{ color: colors.inkFaint, fontFamily: fonts.ui, fontSize: 12, marginTop: 2 }}
                numberOfLines={2}>
                {legacy
                  ? 'Delete and record again to transcribe'
                  : att.transcript
                    ? att.transcript.slice(0, 120) + (att.transcript.length > 120 ? '…' : '')
                    : 'Not transcribed yet'}
              </Text>
            </View>
            <Text
              style={{
                color: isPlaying ? colors.accent : colors.inkMuted,
                fontFamily: fonts.uiMedium,
                fontSize: 13,
              }}>
              {isPlaying
                ? 'Stop'
                : legacy
                  ? 'Delete'
                  : isBusy
                    ? 'Working…'
                    : att.transcript
                      ? 'View'
                      : 'Transcribe'}
            </Text>
          </Pressable>
        );
      })}

      <DetectedReferencesStrip
        items={detected}
        onInsert={(item) => void insertRef(item)}
        onDismiss={(id) => setDetected((prev) => prev.filter((d) => d.id !== id))}
        onInsertHigh={() => {
          const highs = detected.filter((d) => d.confidence === 'high');
          void (async () => {
            for (const item of highs) await insertRef(item);
          })();
        }}
        onDismissAll={() => setDetected([])}
      />

      <ActionSheet
        visible={sheet?.kind === 'menu'}
        onClose={closeSheet}
        title="Recording"
        actions={menuAtt ? menuActionsFor(menuAtt) : []}
      />
      <ActionSheet
        visible={sheet?.kind === 'delete'}
        onClose={closeSheet}
        title="Delete this recording?"
        message="The audio file will be removed from this note."
        actions={
          deleteAtt
            ? [
                {
                  label: 'Delete recording',
                  destructive: true,
                  onPress: () => void removeAttachment(deleteAtt),
                },
              ]
            : []
        }
      />
      <ActionSheet
        visible={sheet?.kind === 'notice'}
        onClose={closeSheet}
        title={sheet?.kind === 'notice' ? sheet.title : undefined}
        message={sheet?.kind === 'notice' ? sheet.message : undefined}
        actions={[{ label: 'Dismiss', onPress: () => {} }]}
      />

      <Modal
        visible={sheet?.kind === 'transcript'}
        transparent
        animationType="fade"
        onRequestClose={closeSheet}>
        <View style={styles.transcriptRoot}>
          <Pressable
            style={[
              styles.transcriptScrim,
              { backgroundColor: isDark ? 'rgba(0,0,0,0.45)' : 'rgba(26,22,19,0.22)' },
            ]}
            onPress={closeSheet}
            accessibilityLabel="Dismiss"
          />
          <View
            style={[
              styles.transcriptSheet,
              {
                backgroundColor: colors.surface,
                borderColor: colors.line,
                paddingBottom: Math.max(insets.bottom, 16) + space[3],
              },
            ]}>
            <View style={[styles.transcriptHandle, { backgroundColor: colors.line }]} />
            <Text style={{ color: colors.ink, fontFamily: fonts.uiSemiBold, fontSize: 17 }}>
              Transcript
            </Text>
            <ScrollView
              style={styles.transcriptScroll}
              contentContainerStyle={{ paddingVertical: space[3] }}
              showsVerticalScrollIndicator>
              <Text
                style={{
                  color: colors.ink,
                  fontFamily: fonts.reading,
                  fontSize: 16,
                  lineHeight: 24,
                }}
                selectable>
                {transcriptAtt?.transcript?.trim() || 'No transcript.'}
              </Text>
            </ScrollView>
            <View style={styles.transcriptActions}>
              <Pressable
                onPress={() => {
                  if (!transcriptAtt) return;
                  addTranscriptToNote(transcriptAtt);
                  closeSheet();
                }}
                style={({ pressed }) => [
                  styles.transcriptBtn,
                  {
                    backgroundColor: colors.accent,
                    opacity: pressed ? 0.85 : 1,
                  },
                ]}
                accessibilityRole="button">
                <Text style={{ color: '#F9F7F3', fontFamily: fonts.uiMedium, fontSize: 15 }}>
                  Add to note
                </Text>
              </Pressable>
              <Pressable
                onPress={() => {
                  if (!transcriptAtt) return;
                  const att = transcriptAtt;
                  closeSheet();
                  requestAnimationFrame(() => void findVerses(att));
                }}
                style={({ pressed }) => [
                  styles.transcriptBtnSecondary,
                  {
                    borderColor: colors.line,
                    opacity: pressed ? 0.72 : 1,
                  },
                ]}
                accessibilityRole="button">
                <Text style={{ color: colors.ink, fontFamily: fonts.uiMedium, fontSize: 15 }}>
                  Find verses
                </Text>
              </Pressable>
              <Pressable onPress={closeSheet} hitSlop={8} accessibilityRole="button">
                <Text
                  style={{
                    color: colors.inkMuted,
                    fontFamily: fonts.uiMedium,
                    fontSize: 14,
                    textAlign: 'center',
                    paddingVertical: space[2],
                  }}>
                  Close
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: space[2], marginBottom: space[3] },
  attRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: space[5],
    paddingVertical: 8,
  },
  transcriptRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  transcriptScrim: {
    ...StyleSheet.absoluteFill,
  },
  transcriptSheet: {
    maxHeight: '78%',
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: space[5],
    paddingTop: space[2],
  },
  transcriptHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginBottom: space[3],
  },
  transcriptScroll: {
    flexGrow: 0,
    maxHeight: 360,
  },
  transcriptActions: {
    gap: space[2],
    marginTop: space[2],
  },
  transcriptBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 10,
  },
  transcriptBtnSecondary: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
  },
});
