import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import { Play, Square } from 'lucide-react-native';
import * as Sentry from '@sentry/react-native';

import { ActionSheet, type ActionSheetItem } from '@/src/components/ActionSheet';
import { getAppDb } from '@/src/database';
import {
  deleteAttachment,
  listAttachmentsForNote,
  rebuildNotePlainText,
  updateAttachmentTranscript,
  type Attachment,
} from '@/src/database/app/attachments';
import { insertNoteReference } from '@/src/database/app/references';
import { getBibleDb } from '@/src/database/bible';
import { useBibleStore } from '@/src/features/bible/store';
import { RecorderControls } from '@/src/features/transcription/RecorderControls';
import { useRecorderStore } from '@/src/features/transcription/recorderStore';
import { useTranscriptionStore } from '@/src/features/transcription/transcriptionStore';
import { DetectedReferencesStrip } from '@/src/features/transcription/DetectedReferencesStrip';
import {
  TranscriptSheet,
  type TranscriptDestination,
} from '@/src/features/transcription/TranscriptSheet';
import { TranscriptionProgressBar } from '@/src/features/transcription/TranscriptionProgress';
import {
  detectReferences,
  type DetectedReference,
} from '@/src/features/transcription/detectReferences';
import { buildTranscriptBlocks } from '@/src/features/transcription/transcriptBlocks';
import {
  insertBlocksIntoNote,
  undoBasketInsert,
  type InsertResult,
} from '@/src/features/study/insertBasket';
import { UndoToast } from '@/src/features/study/UndoToast';
import {
  deleteAttachmentFile,
  fileLooksLikeWav,
  isLegacyCompressedAudioPath,
} from '@/src/features/transcription/audioFiles';
import {
  cancelTranscription,
  isTranscriptionCancelled,
  isWhisperNativeAvailable,
  transcribeAudioFile,
  type TranscribeProgress,
} from '@/src/features/transcription/whisper';
import { useSettingsStore } from '@/src/features/settings/store';
import { noteHasScriptureRef } from '@/src/features/notes/scriptureRefs';
import { LiveVerseChips } from '@/src/features/transcription/live/LiveVerseChips';
import type { EditorDocument } from '@/src/types/blocks';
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
  | null;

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
  const { colors } = useTheme();
  const translation = useBibleStore((s) => s.translation);
  const whisperModel = useSettingsStore((s) => s.whisperModel);

  const documentRef = useRef(document);
  documentRef.current = document;

  const playerRef = useRef<AudioPlayer | null>(null);
  const playingIdRef = useRef<string | null>(null);

  const pending = useRecorderStore((s) => s.pending);
  const setPending = useRecorderStore((s) => s.setPending);
  /**
   * `runTranscribe` closes over fresh state and is rebuilt every render, so
   * naming it in the claim effect's deps would re-run the claim constantly.
   * The ref gives the effect the current version without depending on it.
   */
  const transcribeRef = useRef<(attachmentId: string, localPath: string) => void>(
    () => {}
  );

  const [attachments, setAttachments] = useState<Attachment[]>([]);
  // Transcription state lives in a store so it survives this panel being
  // unmounted by the split view mid-run.
  const progress = useTranscriptionStore((s) => s.progress);
  const transcribingId = useTranscriptionStore((s) => s.attachmentId);
  const cancelling = useTranscriptionStore((s) => s.cancelling);
  const skipped = useTranscriptionStore((s) => s.skipped);
  const [detected, setDetected] = useState<DetectedReference[]>([]);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [transcriptAtt, setTranscriptAtt] = useState<Attachment | null>(null);
  const [transcriptRefs, setTranscriptRefs] = useState<DetectedReference[]>([]);
  const [lastInsert, setLastInsert] = useState<InsertResult | null>(null);

  /** Human-readable phase for the row while a transcription is in flight. */
  const transcribeStatus = cancelling
    ? 'Stopping…'
    : progress?.phase === 'downloading'
      ? `Downloading model… ${progress.progress}%`
      : progress?.phase === 'loading'
        ? 'Loading model…'
        : progress?.phase === 'transcribing'
          ? `Transcribing… ${progress.progress}%`
          : progress?.phase === 'error'
            ? 'Transcription failed'
            : 'Preparing…';

  /**
   * Stop the run and let the recorder go again.
   *
   * The transcriber only notices between decode steps, so this marks intent
   * and the run unwinds itself; `runTranscribe`'s catch does the bookkeeping.
   */
  const cancelTranscribe = useCallback(() => {
    const store = useTranscriptionStore.getState();
    if (!store.attachmentId || store.cancelling) return;
    store.beginCancel();
    // False means the run finished between the tap and here — harmless, the
    // normal completion path is already unwinding it.
    cancelTranscription();
  }, []);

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
      // Never place a ribbon for a reference the note already shows.
      // `buildTranscriptBlocks` emits a scripture block for every high-tier
      // reference in the transcript, so without this the stop-time add
      // re-ribbons every verse Live Scripture Detection already placed during
      // the sermon. The note screen's own append has always guarded this; this
      // path did not, and it is the one the transcript travels.
      const merged: EditorDocument['blocks'] = [];
      for (const b of blocks) {
        if (b.type === 'scripture') {
          const label = b.label ?? '';
          if (noteHasScriptureRef(doc.blocks, label)) continue;
          if (noteHasScriptureRef(merged, label)) continue;
        }
        merged.push(b);
      }
      if (!merged.length) return;
      onDocumentChange({ ...doc, blocks: [...doc.blocks, ...merged] });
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

  // The recorder now saves the attachment itself, because a recording can be
  // stopped while this pane is unmounted. All that's left here is to pick the
  // result up: refresh the list and kick off transcription.
  useEffect(() => {
    if (!pending || pending.noteId !== noteId) return;
    const claimed = pending;
    setPending(null);
    void (async () => {
      try {
        // Recordings live in the Audio pane / attachments list only — not as note blocks.
        await reload();
        if (!fileLooksLikeWav(claimed.localPath)) {
          showNotice(
            'Recording failed',
            'That clip didn’t save correctly. Delete it and try recording again.'
          );
          return;
        }
        if (isWhisperNativeAvailable()) {
          transcribeRef.current(claimed.attachmentId, claimed.localPath);
        }
      } catch (e) {
        Sentry.captureException(e);
        showNotice('Audio', userFacingError(e, 'Couldn’t save the recording.'));
      }
    })();
  }, [pending, noteId, reload, setPending, showNotice]);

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

    // whisper.rn has a single native context. Taking the lock here is what
    // stops a second tap — after this panel remounted and forgot it was busy —
    // from calling in again and throwing "Context is already transcribing".
    const store = useTranscriptionStore.getState();
    if (!store.begin(attachmentId, noteId)) {
      showNotice(
        'Already transcribing',
        'One recording is being transcribed. Wait for it to finish, then try this one.'
      );
      return;
    }

    try {
      const text = await transcribeAudioFile(localPath, {
        modelId: whisperModel,
        onProgress: (p) => useTranscriptionStore.getState().setProgress(p),
      });
      if (!text) {
        // Silent — row still shows “Not transcribed yet”; no blocking chatter sheet
        return;
      }

      const db = await getAppDb();
      await updateAttachmentTranscript(db, attachmentId, text);
      // Transcript stays on the attachment — do not append into the note body.
      await rebuildNotePlainText(db, noteId, documentToPlainText(documentRef.current));

      const bibleDb = await getBibleDb();
      const refs = await detectReferences(bibleDb, text, translation);
      setDetected(refs);
      await reload();
      // No enrichment / success chatter sheets — attachment preview + verse strip are enough
    } catch (e) {
      // A cancel is a choice, not a fault: no alert, no Sentry, and the clip
      // is remembered as skipped so the recorder doesn't hold it against you.
      if (isTranscriptionCancelled(e)) {
        useTranscriptionStore.getState().markSkipped(attachmentId);
        return;
      }
      if (__DEV__) console.error(e);
      Sentry.captureException(e);
      showNotice(
        'Transcription failed',
        userFacingError(e, 'Couldn’t finish transcription. Try again.')
      );
      useTranscriptionStore
        .getState()
        .setProgress({ phase: 'error', progress: 0, message: 'Failed' });
    } finally {
      // Release the lock even on failure, or every later attempt is refused.
      // A cancel clears it at once: the whole point was to record again now,
      // and the 800 ms is only there to let a final state be read.
      if (useTranscriptionStore.getState().cancelling) {
        useTranscriptionStore.getState().end();
      } else {
        setTimeout(() => useTranscriptionStore.getState().end(), 800);
      }
    }
  };

  transcribeRef.current = (attachmentId, localPath) =>
    void runTranscribe(attachmentId, localPath);

  const findVerses = async (att: Attachment) => {
    if (!att.transcript) return;
    const bibleDb = await getBibleDb();
    const refs = await detectReferences(bibleDb, att.transcript, translation);
    setDetected(refs);
  };

  const openMenu = (att: Attachment) => {
    setSheet({ kind: 'menu', att });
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
    if (transcribingId === att.id) return;
    if (!att.transcript) {
      void runTranscribe(att.id, att.localPath);
      return;
    }
    // Transcribed already — open the full text so it can be read and used.
    void openTranscript(att);
  };

  /** Detection runs once, on open, and the result feeds both preview and insert. */
  const openTranscript = async (att: Attachment) => {
    setTranscriptAtt(att);
    setTranscriptRefs([]);
    if (!att.transcript) return;
    try {
      const bibleDb = await getBibleDb();
      setTranscriptRefs(await detectReferences(bibleDb, att.transcript, translation));
    } catch (e) {
      // A preview without highlights is still a usable preview.
      Sentry.captureException(e);
    }
  };

  /**
   * The whole transcript, as editable paragraph blocks, in one write.
   * High-confidence references land inline as ribbon verses; medium ones stay
   * in the confirm strip rather than being written without asking.
   */
  const addTranscriptToNote = async (
    destination: TranscriptDestination,
    keepAudio: boolean
  ) => {
    const att = transcriptAtt;
    if (!att?.transcript) return;
    const blocks = buildTranscriptBlocks(att.transcript, transcriptRefs);
    if (!blocks.length) return;

    const toCurrent = destination === 'current';
    try {
      const result = await insertBlocksIntoNote({
        blocks,
        noteId: toCurrent ? noteId : undefined,
        createNew: toCurrent ? undefined : { title: 'Sermon notes' },
        liveDocument: toCurrent ? documentRef.current : null,
        onLiveAppend: toCurrent ? appendBlocks : undefined,
      });
      if (!result) return;

      // Only meaningful for a new note — on the current one the recording is
      // already attached.
      if (keepAudio && !toCurrent) {
        const db = await getAppDb();
        await db.runAsync(`UPDATE attachments SET note_id = ? WHERE id = ?`, [
          result.noteId,
          att.id,
        ]);
        await reload();
      }

      setTranscriptAtt(null);
      setLastInsert(result);
      // Medium-confidence references become confirmable chips.
      setDetected(transcriptRefs.filter((r) => r.tier === 'medium'));
    } catch (e) {
      Sentry.captureException(e);
      showNotice('Add to note', userFacingError(e, 'Couldn’t add the transcript.'));
    }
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
          label: 'Read full transcript',
          onPress: () => void openTranscript(att),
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

  return (
    <View style={styles.wrap}>
      {/* Docked: sized against the pane, never scrolled away from its own
          buttons. Everything below it scrolls. */}
      <RecorderControls
        noteId={noteId}
        canStart={
          !attachments.some(
            (a) =>
              !a.transcript &&
              // A clip whose transcription you cancelled is a decision already
              // made, not an oversight to be nagged about.
              !skipped.includes(a.id) &&
              !isLegacyCompressedAudioPath(a.localPath)
          )
        }
      />

      <ScrollView
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        contentContainerStyle={{ paddingBottom: space[3] }}>
        {/* Directly beneath the recorder that produced them, and first in the
            list so a verse offered mid-sermon is the next thing you see. */}
        <LiveVerseChips />

        {progress && progress.phase !== 'done' && progress.phase !== 'error' ? (
          <TranscriptionProgressBar
            progress={progress}
            cancelling={cancelling}
            onCancel={cancelTranscribe}
          />
        ) : null}

        {attachments.map((att) => {
        const legacy = isLegacyCompressedAudioPath(att.localPath);
        const isPlaying = playingId === att.id;
        const isBusy = transcribingId === att.id;
        const isSkipped = !att.transcript && skipped.includes(att.id);
        return (
          <View key={att.id} style={styles.attRow}>
            {/* Playback is its own control. It used to be buried in the
                long-press menu, which meant a recording could be transcribed
                but never listened to. */}
            <Pressable
              onPress={() => void playAttachment(att)}
              disabled={legacy}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={isPlaying ? 'Stop playback' : 'Play recording'}
              style={({ pressed }) => [
                styles.playBtn,
                { borderColor: colors.line, opacity: legacy ? 0.35 : pressed ? 0.6 : 1 },
              ]}>
              {isPlaying ? (
                <Square size={13} color={colors.accent} fill={colors.accent} />
              ) : (
                <Play size={14} color={colors.ink} fill={colors.ink} />
              )}
            </Pressable>

            <Pressable
              onPress={() => primaryTap(att)}
              onLongPress={() => openMenu(att)}
              delayLongPress={280}
              style={({ pressed }) => [styles.attBody, { opacity: pressed ? 0.72 : 1 }]}>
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
                  : isBusy
                    ? transcribeStatus
                    : att.transcript
                      ? att.transcript.slice(0, 120) + (att.transcript.length > 120 ? '…' : '')
                      : isSkipped
                        ? 'Skipped · tap to transcribe'
                        : 'Not transcribed yet'}
              </Text>
            </Pressable>

            <Text
              style={{
                color: isBusy ? colors.accent : colors.inkMuted,
                fontFamily: fonts.uiMedium,
                fontSize: 13,
              }}>
              {legacy
                ? 'Delete'
                : isBusy
                  ? 'Working…'
                  : att.transcript
                    ? 'Read'
                    : 'Transcribe'}
            </Text>
          </View>
        );
      })}

        <DetectedReferencesStrip
          items={detected}
          onInsert={(item) => void insertRef(item)}
          onDismiss={(id) => setDetected((prev) => prev.filter((d) => d.id !== id))}
          onInsertHigh={() => {
            const highs = detected.filter((d) => d.tier === 'high');
            void (async () => {
              for (const item of highs) await insertRef(item);
            })();
          }}
          onDismissAll={() => setDetected([])}
        />
      </ScrollView>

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
      <TranscriptSheet
        visible={transcriptAtt !== null}
        transcript={transcriptAtt?.transcript ?? ''}
        references={transcriptRefs}
        canUseCurrentNote
        hasAudio={transcriptAtt !== null}
        onClose={() => setTranscriptAtt(null)}
        onAdd={(destination, keepAudio) => void addTranscriptToNote(destination, keepAudio)}
      />

      <UndoToast
        visible={lastInsert !== null}
        message={lastInsert ? `Transcript added to ${lastInsert.noteTitle}` : ''}
        onUndo={() => {
          const result = lastInsert;
          setLastInsert(null);
          if (result) void undoBasketInsert(result);
        }}
        onDismiss={() => setLastInsert(null)}
      />

      <ActionSheet
        visible={sheet?.kind === 'notice'}
        onClose={closeSheet}
        title={sheet?.kind === 'notice' ? sheet.title : undefined}
        message={sheet?.kind === 'notice' ? sheet.message : undefined}
        actions={[{ label: 'Dismiss', onPress: () => {} }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minHeight: 0 },
  list: { flex: 1, minHeight: 0 },
  attRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: space[5],
    paddingVertical: 10,
  },
  attBody: { flex: 1 },
  playBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
